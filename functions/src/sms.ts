import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import axios from 'axios';
import { createHash } from 'crypto';

type Recipient = { eventGuestId: string; rsvpToken: string };
type Request = {
  eventId: string;
  kind: 'invitation' | 'reminder';
  recipients: Recipient[];
};
const validId = (id: unknown) =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id);

export function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const number = value.replace(/[\s()-]/g, '').replace(/^00/, '+');
  if (/^[1-9]\d{8}$/.test(number)) return '+48' + number;
  return /^\+[1-9]\d{7,14}$/.test(number) ? number : null;
}

export async function sendSms(
  data: Request,
  context: functions.https.CallableContext
) {
  const uid = context.auth?.uid;
  const ErrorType = functions.https.HttpsError;
  if (!uid) throw new ErrorType('unauthenticated', 'Zaloguj się');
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

  async function deliver({ eventGuestId, rsvpToken }: Recipient) {
    const guest = (
      await db.collection('guests').doc(eventGuestId).get()
    ).data();
    if (!guest || guest.eventId !== eventId) return 'failed';
    let phone = guest.phone;
    if (guest.contactId) {
      if (!validId(guest.contactId)) return 'failed';
      const contact = (
        await db.collection('contacts').doc(guest.contactId).get()
      ).data();
      if (!contact || contact.userId !== uid) return 'failed';
      phone = contact.phone ?? phone;
    }
    const to = normalizePhone(phone);
    if (!to) return phone ? 'failed' : 'skipped';
    const match = await db
      .collection('rsvpTokens')
      .where('token', '==', rsvpToken)
      .limit(1)
      .get();
    const link = match.docs[0]?.data();
    if (
      !link ||
      link.eventId !== eventId ||
      link.eventGuestId !== eventGuestId ||
      link.isUsed ||
      (link.expiresAt && link.expiresAt.toMillis() <= Date.now())
    )
      return 'failed';

    // Reserve before POST. A timeout can mean Twilio already accepted the SMS.
    const day = new Date().toISOString().slice(0, 10);
    const key = createHash('sha256')
      .update(JSON.stringify([uid, eventId, eventGuestId, kind, day]))
      .digest('hex');
    const lock = db.collection('smsDispatches').doc(key);
    const quota = db.collection('smsUsage').doc(day + '-' + uid);
    const reserved = await db.runTransaction(async tx => {
      if ((await tx.get(lock)).exists) return false;
      const count = (await tx.get(quota)).data()?.count || 0;
      if (count >= 100) throw new Error('SMS limit');
      tx.set(quota, { userId: uid, count: count + 1 });
      tx.create(lock, { userId: uid, status: 'pending', day });
      return true;
    });
    if (!reserved) return 'skipped';
    const label = kind === 'reminder' ? 'Przypomnienie' : 'Zaproszenie';
    const body = new URLSearchParams({
      From: from,
      To: to,
      Body: 'PartyPass: ' + label + '. RSVP: ' + origin + '/rsvp/' + rsvpToken,
    });
    const response = await axios.post(
      'https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json',
      body.toString(),
      {
        auth: { username: sid, password: token },
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 8000,
        maxRedirects: 0,
      }
    );
    if (
      !response.data?.sid ||
      ['failed', 'undelivered'].includes(response.data.status)
    )
      return 'failed';
    await lock.update({ status: 'accepted', sid: response.data.sid });
    return 'sent';
  }

  const results: { eventGuestId: string; status: string }[] = [];
  for (const recipient of recipients) {
    const status = await deliver(recipient).catch(() => 'failed');
    results.push({ eventGuestId: recipient.eventGuestId, status });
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

export const sendSmsInvitations = functions
  .runWith({
    secrets: ['SMS_CONFIG'],
    timeoutSeconds: 540,
  })
  .https.onCall(sendSms);
