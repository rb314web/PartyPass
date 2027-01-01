import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import { inEurope } from './region';
import { assertOpen } from './delivery';
import axios from 'axios';
import { createHash } from 'crypto';

import { normalizePhone, standalonePhone } from './phone';
export { normalizePhone } from './phone';

type Recipient = {
  eventGuestId: string;
  rsvpToken: string;
  expectedPhone: string;
};
type SmsOutcome = {
  status: 'failed' | 'sent' | 'skipped';
  retryable?: boolean;
  error?: string;
};
type Request = {
  eventId: string;
  kind: 'invitation' | 'reminder';
  recipients: Recipient[];
};
const validId = (id: unknown) =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id);

function smsConfig(uid: string) {
  const ErrorType = functions.https.HttpsError;
  const config = JSON.parse(process.env.SMS_CONFIG || '{}');
  const { sid, token, from, origin, users } = config;
  if (
    !/^AC[\da-f]{32}$/i.test(sid) ||
    !token ||
    !from ||
    !/^https:\/\/[\w.-]+$/.test(origin) ||
    !Array.isArray(users)
  )
    throw new ErrorType('failed-precondition', 'Brak konfiguracji SMS');
  if (!users.includes(uid))
    throw new ErrorType('permission-denied', 'SMS nieaktywny dla konta');
  return { sid, token, from, origin };
}

export const smsAvailability = inEurope()
  .runWith({ secrets: ['SMS_CONFIG'] })
  .https.onCall((_data, context) => {
    if (!context.auth)
      throw new functions.https.HttpsError('unauthenticated', 'Zaloguj się');
    try {
      smsConfig(context.auth.uid);
      return { enabled: true };
    } catch (error) {
      if (
        error instanceof functions.https.HttpsError &&
        error.code === 'permission-denied'
      )
        return { enabled: false };
      throw error;
    }
  });

export async function sendSms(
  data: Request,
  context: functions.https.CallableContext
) {
  const uid = context.auth?.uid;
  const ErrorType = functions.https.HttpsError;
  if (!uid) throw new ErrorType('unauthenticated', 'Zaloguj się');
  const { sid, token, from, origin } = smsConfig(uid);
  const { eventId, kind, recipients } = data || {};
  if (
    !validId(eventId) ||
    !['invitation', 'reminder'].includes(kind) ||
    !Array.isArray(recipients) ||
    !recipients.length ||
    recipients.length > 50 ||
    recipients.some(r => !validId(r?.eventGuestId) || !validId(r?.rsvpToken))
  )
    throw new ErrorType(
      'invalid-argument',
      'Wybierz od 1 do 50 poprawnych zaproszeń'
    );
  const db = admin.firestore();
  const event = (await db.collection('events').doc(eventId).get()).data();
  if (event?.userId !== uid)
    throw new ErrorType('permission-denied', 'Brak dostępu do wydarzenia');

  assertOpen(event);
  const failed = (error: string, retryable = false): SmsOutcome => ({
    status: 'failed',
    error,
    retryable,
  });
  async function deliver({
    eventGuestId,
    rsvpToken,
    expectedPhone,
  }: Recipient): Promise<SmsOutcome> {
    const expected = normalizePhone(expectedPhone);
    if (!expected)
      return {
        status: 'skipped',
        error: 'Odśwież listę i potwierdź numer telefonu.',
      };
    // Reserve before POST. A timeout can mean Twilio already accepted the SMS.
    const day = new Date().toISOString().slice(0, 10);
    const key = createHash('sha256')
      .update(JSON.stringify([uid, eventId, eventGuestId, kind, day]))
      .digest('hex');
    const lock = db.collection('smsDispatches').doc(key);
    const quota = db.collection('smsUsage').doc(day + '-' + uid);
    const reserved = await db.runTransaction<SmsOutcome | { to: string }>(
      async tx => {
        const guest = (
          await tx.get(db.collection('guests').doc(eventGuestId))
        ).data();
        if (!guest || guest.eventId !== eventId)
          return failed('Gość nie należy do wydarzenia.');
        if (kind === 'reminder' && guest.status && guest.status !== 'pending')
          return { status: 'skipped', error: 'Gość już odpowiedział.' };
        let phone: unknown;
        if (guest.contactId) {
          if (!validId(guest.contactId))
            return failed('Nieprawidłowy kontakt.');
          const contact = (
            await tx.get(db.collection('contacts').doc(guest.contactId))
          ).data();
          if (!contact || contact.userId !== uid)
            return failed('Kontakt jest niedostępny.');
          phone = contact.phone;
        } else {
          phone = standalonePhone(guest);
          if (phone === null)
            return {
              status: 'skipped',
              error:
                'Rozbieżne numery telefonu. Potwierdź numer na liście gości.',
            };
        }
        const to = normalizePhone(phone);
        if (!to)
          return phone
            ? failed('Popraw numer telefonu w kontaktach.')
            : { status: 'skipped', error: 'Brak numeru telefonu.' };
        if (to !== expected)
          return {
            status: 'skipped',
            error: 'Numer zmienił się. Odśwież listę i potwierdź odbiorcę.',
          };
        const match = await tx.get(
          db.collection('rsvpTokens').where('token', '==', rsvpToken).limit(1)
        );
        const link = match.docs[0]?.data();
        if (
          !link ||
          link.eventId !== eventId ||
          (link.eventGuestId || link.guestId) !== eventGuestId ||
          (link.expiresAt && link.expiresAt.toMillis() <= Date.now())
        )
          return failed(
            'Link RSVP jest nieaktywny. Przygotuj nowe zaproszenie.'
          );

        const current = (
          await tx.get(db.collection('events').doc(eventId))
        ).data();
        if (!current || current.userId !== uid)
          return failed('Wydarzenie niedostępne.');
        try {
          assertOpen(current);
        } catch {
          return failed('Termin RSVP minął.');
        }
        if ((await tx.get(lock)).exists)
          return {
            status: 'skipped',
            error: 'Dziś podjęto już próbę wysyłki tego SMS-a.',
          };
        const count = (await tx.get(quota)).data()?.count || 0;
        if (count >= 100)
          return failed('Osiągnięto dzienny limit 100 prób wysyłki SMS.');
        tx.set(quota, { userId: uid, count: count + 1 });
        tx.create(lock, { userId: uid, status: 'pending', day });
        return { to };
      }
    );
    if (!('to' in reserved)) return reserved;
    const label = kind === 'reminder' ? 'Przypomnienie' : 'Zaproszenie';
    const body = new URLSearchParams({
      From: from,
      To: reserved.to,
      Body: 'PartyPass: ' + label + '. RSVP: ' + origin + '/rsvp/' + rsvpToken,
    });
    const response = await axios
      .post(
        'https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json',
        body.toString(),
        {
          auth: { username: sid, password: token },
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 8000,
          maxRedirects: 0,
        }
      )
      .catch(() => null);
    const accepted =
      !!response?.data?.sid &&
      !['failed', 'undelivered'].includes(response.data.status);
    // Lista gości pokazuje organizatorowi wynik ostatniej próby.
    try {
      await db
        .collection('guests')
        .doc(eventGuestId)
        .update({
          ['smsStatus.' + kind]: {
            status: accepted ? 'sent' : 'failed',
            at: new Date(),
          },
        });
    } catch {
      functions.logger.warn('Nie zapisano statusu SMS gościa');
    }
    if (!accepted)
      return failed(
        'Brak potwierdzenia z Twilio. Kolejna próba jest zablokowana do końca dnia UTC.'
      );
    try {
      await lock.update({ status: 'accepted', sid: response.data.sid });
    } catch {
      functions.logger.warn('Nie zapisano statusu przyjętego SMS');
    }
    return { status: 'sent' };
  }

  const results: (SmsOutcome & { eventGuestId: string })[] = [];
  for (const recipient of recipients) {
    const outcome = await deliver(recipient).catch(() =>
      failed('Nie udało się przygotować wysyłki SMS.', true)
    );
    results.push({ eventGuestId: recipient.eventGuestId, ...outcome });
    try {
      await db.collection('invitationLogs').add({
        eventId,
        userId: uid,
        eventGuestId: recipient.eventGuestId,
        channel: 'sms',
        kind,
        status: outcome.status,
        errorMessage: outcome.error ?? null,
        sentAt: new Date(),
        guestName: '',
        recipient: '',
      });
    } catch {
      functions.logger.warn('Nie zapisano historii SMS');
    }
  }
  const count = (status: string) =>
    results.filter(r => r.status === status).length;
  return {
    results,
    sent: count('sent'),
    failed: count('failed'),
    skipped: count('skipped'),
  };
}

export const sendSmsInvitations = inEurope()
  .runWith({
    secrets: ['SMS_CONFIG'],
    timeoutSeconds: 540,
  })
  .https.onCall(sendSms);
