import axios from 'axios';
import { createHash } from 'crypto';
import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import { fromApp } from './region';
import { contactMail, testMail, verificationMail } from './mailTemplates';
import {
  MAIL_SECRET,
  getAppBaseUrl,
  isEmailRejection,
  mailConfigured,
  nextServiceUsage,
  rejectionText,
  sendMail,
  SERVICE_LIMIT,
  serviceQuota,
} from './mailer';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PER_SENDER = 5;
// Spam z formularza nie może zużyć wspólnej puli zaproszeń ani zablokować
// pomocy dla zalogowanych, dlatego goście strony mają niższy limit łączny.
const ANONYMOUS_TOTAL = 40;
const TOTAL = 60;
// Masowe rejestracje nie mogą zużyć puli zaproszeń. Po limicie panel prosi
// o taką samą wiadomość Firebase.
const VERIFICATIONS = { perSender: 3, total: 60 };
const PRIORITY: Record<string, string> = {
  low: 'Niski',
  medium: 'Średni',
  high: 'Wysoki',
};

const captchaRequired = () => process.env.TURNSTILE_ENABLED === 'true';

function fail(
  code: functions.https.FunctionsErrorCode,
  message: string
): never {
  throw new functions.https.HttpsError(code, message);
}

const field = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

// Dokument trzyma tylko bieżący dzień, więc skróty adresów nie gromadzą się.
async function reserve(
  sender: string,
  anonymous: boolean,
  pool: 'contact' | 'verification' = 'contact',
  limits = { perSender: PER_SENDER, total: TOTAL }
) {
  const db = admin.firestore();
  const ref = db.collection('emailUsage').doc(pool);
  const key = createHash('sha256').update(sender.toLowerCase()).digest('hex');
  await db.runTransaction(
    async tx => {
      const [form, service] = await tx.getAll(ref, serviceQuota());
      const usage = nextServiceUsage(service);
      if (!usage) fail('resource-exhausted', SERVICE_LIMIT);
      const today = form.get('day') === usage.day ? form.data()! : {};
      const total = today.total || 0;
      const guests = today.anonymous || 0;
      const senders = today.senders || {};
      const own = senders[key] || 0;
      if (
        own >= limits.perSender ||
        total >= limits.total ||
        (anonymous && guests >= ANONYMOUS_TOTAL)
      )
        fail(
          'resource-exhausted',
          'Wysłano już zbyt wiele wiadomości. Spróbuj ponownie jutro.'
        );
      tx.set(ref, {
        day: usage.day,
        total: total + 1,
        anonymous: guests + (anonymous ? 1 : 0),
        senders: { ...senders, [key]: own + 1 },
      });
      tx.set(serviceQuota(), usage);
    },
    { maxAttempts: 10 }
  );
}

async function verifyCaptcha(token: unknown) {
  let success = false;
  if (typeof token === 'string' && token && token.length <= 2048) {
    try {
      const { data } = await axios.post(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        { secret: process.env.TURNSTILE_SECRET_KEY, response: token },
        { timeout: 5000 }
      );
      success = data?.success === true;
    } catch {
      functions.logger.error('Turnstile nie odpowiada');
    }
  }
  if (!success)
    fail(
      'failed-precondition',
      'Nie udało się potwierdzić, że nie jesteś robotem. Spróbuj ponownie.'
    );
}

export const emailCommand = fromApp()
  .runWith({
    maxInstances: 5,
    secrets: [
      MAIL_SECRET,
      ...(captchaRequired() ? ['TURNSTILE_SECRET_KEY'] : []),
    ],
  })
  .https.onCall(async (data, context) => {
    const uid = context.auth?.uid;
    if (!['contact', 'test', 'verify'].includes(data?.action))
      fail('invalid-argument', 'Nieznana operacja.');
    if (!mailConfigured())
      fail(
        'failed-precondition',
        'Wysyłka e-maili nie jest jeszcze skonfigurowana.'
      );

    try {
      if (data.action === 'verify') {
        if (!uid) fail('unauthenticated', 'Zaloguj się.');
        // Adres z konta, a nie z żądania.
        const { email, emailVerified } = await admin.auth().getUser(uid);
        if (!email) fail('failed-precondition', 'Konto nie ma adresu e-mail.');
        if (emailVerified) return { sent: false };
        await reserve(uid, false, 'verification', VERIFICATIONS);
        const code = new URL(
          await admin.auth().generateEmailVerificationLink(email)
        ).searchParams.get('oobCode');
        if (!code) fail('internal', 'Nie udało się utworzyć linku.');
        const english = data.language === 'en';
        const url = new URL(getAppBaseUrl() + '/auth/action');
        url.searchParams.set('mode', 'verifyEmail');
        url.searchParams.set('oobCode', code);
        url.searchParams.set('lang', english ? 'en' : 'pl');
        await sendMail({ to: email, ...verificationMail(url.href, english) });
        return { sent: true };
      }

      if (data.action === 'test') {
        if (!uid) fail('unauthenticated', 'Zaloguj się.');
        const email = context.auth?.token.email;
        if (!email || context.auth?.token.email_verified !== true)
          fail('failed-precondition', 'Najpierw potwierdź swój adres e-mail.');
        await reserve(uid, false);
        await sendMail({
          to: email,
          subject: 'Test powiadomień PartyPass',
          ...testMail(),
        });
        return { sent: true };
      }

      const name = field(data.name, 100);
      const email = field(data.email, 254);
      const message = field(data.message, 5000);
      const subject = field(data.subject, 150);
      if (!name || !message || !EMAIL.test(email))
        fail('invalid-argument', 'Uzupełnij imię, adres e-mail i wiadomość.');
      if (!uid && captchaRequired()) await verifyCaptcha(data.turnstileToken);
      await reserve(uid || email, !uid);
      await sendMail({
        to: process.env.CONTACT_EMAIL || 'kontakt@partypass.pl',
        replyTo: { email, name },
        subject: 'Kontakt: ' + (subject || name),
        ...contactMail({
          name,
          email,
          subject,
          message,
          priority: PRIORITY[data.priority] || '',
          account: uid || '',
        }),
      });
      return { sent: true };
    } catch (error) {
      if (error instanceof functions.https.HttpsError) throw error;
      fail(
        'unavailable',
        isEmailRejection(error)
          ? rejectionText(error)
          : 'Nie udało się potwierdzić wysyłki. Wiadomość mogła jednak dotrzeć.'
      );
    }
  });
