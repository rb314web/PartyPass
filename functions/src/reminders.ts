import * as admin from 'firebase-admin';
import * as functions from 'firebase-functions';
import { inEurope } from './region';
import { createHash } from 'crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import {
  MAIL_SECRET,
  getAppBaseUrl,
  isEmailRejection,
  mailConfigured,
  nextServiceUsage,
  serviceQuota,
} from './mailer';
import { eventZone } from './delivery';
import { sendInvitationEmail } from './invitations';

const hour = 3600000;
const day = 24 * hour;
type Data = FirebaseFirestore.DocumentData;

function usableLink(link: Data, now: number) {
  return (
    typeof link.token === 'string' &&
    link.token.length > 0 &&
    (link.expiresAt == null ||
      (link.expiresAt instanceof Timestamp && link.expiresAt.toMillis() > now))
  );
}

function blocksReminder(marker: Data | undefined, due: number) {
  return (
    marker?.status === 'pending' ||
    (marker?.status === 'sent' &&
      (!(marker.at instanceof Timestamp) || marker.at.toMillis() >= due))
  );
}

export function isDue(event: Data, days: number, now: number) {
  if (!(event.date instanceof Timestamp)) return false;
  const start = event.date.toMillis();
  const due = start - days * day;
  return (
    event.status === 'active' &&
    event.settings?.automaticEmail === true &&
    event.settings.sendReminders === true &&
    Array.isArray(event.settings.reminderDays) &&
    event.settings.reminderDays.includes(days) &&
    now >= due &&
    now < due + hour &&
    now < start &&
    (event.rsvpDeadline == null ||
      (event.rsvpDeadline instanceof Timestamp &&
        now < event.rsvpDeadline.toMillis()))
  );
}

// A deterministic history record reserves each delivery before the external call.
// A timeout is ambiguous, so the scheduler never resends a reserved message.
export async function runReminders(clock = Date.now) {
  const db = admin.firestore();
  const started = clock();
  const base = getAppBaseUrl();
  let sent = 0;
  for (const days of [1, 7]) {
    const until = started + days * day;
    const events = await db
      .collection('events')
      .where('date', '>', new Date(until - hour))
      .where('date', '<=', new Date(until))
      .get();
    for (const doc of events.docs) {
      if (!isDue(doc.data(), days, clock())) continue;
      if (!mailConfigured() || !base.startsWith('https://'))
        throw new Error(
          'Skonfiguruj BREVO_API_KEY i publiczny adres HTTPS APP_BASE_URL.'
        );
      const [history, tokens] = await Promise.all(
        ['invitationLogs', 'rsvpTokens'].map(name =>
          db.collection(name).where('eventId', '==', doc.id).get()
        )
      );
      const start = doc.get('date').toMillis();
      const due = start - days * day;
      const skip = new Set<string>();
      const last = new Map<string, Data>();
      const reserved = new Set(history.docs.map(row => row.id));
      for (const row of history.docs) {
        const log = row.data();
        if (
          log.userId !== doc.get('userId') ||
          log.channel !== 'email' ||
          log.status !== 'sent' ||
          typeof log.eventGuestId !== 'string' ||
          !log.eventGuestId ||
          log.eventGuestId.includes('/')
        )
          continue;
        // Without a timestamp we cannot rule out a more recent delivery.
        if (
          !(log.sentAt instanceof Timestamp) ||
          log.sentAt.toMillis() >= due
        ) {
          skip.add(log.eventGuestId);
          continue;
        }
        if (log.kind !== 'invitation') continue;
        const previous = last.get(log.eventGuestId);
        if (!previous || previous.sentAt.toMillis() < log.sentAt.toMillis())
          last.set(log.eventGuestId, log);
      }
      const links = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
      for (const row of tokens.docs) {
        const token = row.data();
        const id = token.eventGuestId || token.guestId;
        if (!usableLink(token, clock())) continue;
        if (token.createdAt != null && !(token.createdAt instanceof Timestamp))
          continue;
        if (
          (links.get(id)?.get('createdAt')?.toMillis() ?? -1) <
          (token.createdAt?.toMillis() ?? 0)
        )
          links.set(id, row);
      }
      for (const [id, prior] of last) {
        if (clock() - started > 250000) return sent;
        const token = links.get(id);
        if (!token || skip.has(id)) continue;
        const key = createHash('sha256')
          .update(JSON.stringify([doc.id, id, start, days]))
          .digest('hex');
        if (reserved.has(key)) continue;
        const ref = db.collection('invitationLogs').doc(key);
        const guestRef = db.collection('guests').doc(id);
        // Share the guest marker with sendInvitations. Both paths read and
        // reserve it transactionally, even when the history snapshot is stale.
        const marker = (status: 'pending' | 'sent' | 'failed') => ({
          id: key,
          status,
          at: FieldValue.serverTimestamp(),
        });
        try {
          const job = await db.runTransaction(async tx => {
            const [lock, current, guestSnap, tokenSnap, usage] =
              await tx.getAll(
                ref,
                doc.ref,
                guestRef,
                token.ref,
                serviceQuota()
              );
            const event = current.data(),
              guest = guestSnap.data(),
              link = tokenSnap.data();
            // A resend may have started since the history query. Do not follow
            // an invitation in progress or just sent with an automatic reminder.
            if (
              blocksReminder(guest?.manualEmail?.invitation, due) ||
              blocksReminder(guest?.manualEmail?.reminder, due) ||
              lock.exists ||
              !event ||
              !guest ||
              !link ||
              event.userId !== prior.userId ||
              !isDue(event, days, clock()) ||
              event.date.toMillis() !== start ||
              guest.eventId !== doc.id ||
              guest.status !== 'pending' ||
              link.eventId !== doc.id ||
              (link.eventGuestId || link.guestId) !== id ||
              !usableLink(link, clock())
            )
              return null;
            const person = guest.contactId
              ? (
                  await tx.get(db.collection('contacts').doc(guest.contactId))
                ).data()
              : guest;
            if (
              !person ||
              (guest.contactId && person.userId !== event.userId) ||
              !person.email ||
              person.email.trim() !== prior.recipient
            )
              return null;
            // Bez rezerwacji, aby następny przebieg mógł spróbować ponownie.
            const service = nextServiceUsage(usage);
            if (!service) {
              functions.logger.error(
                'Dzienny limit e-maili serwisu wyczerpany'
              );
              return null;
            }
            const invite = {
              eventGuestId: id,
              firstName: person.firstName || '',
              lastName: person.lastName || '',
              email: prior.recipient,
              rsvpUrl: base + '/rsvp/' + encodeURIComponent(link.token),
            };
            tx.set(serviceQuota(), service);
            tx.update(guestRef, { 'manualEmail.reminder': marker('pending') });
            tx.create(ref, {
              eventId: doc.id,
              eventGuestId: id,
              userId: event.userId,
              guestName: (invite.firstName + ' ' + invite.lastName).trim(),
              recipient: invite.email,
              channel: 'email',
              kind: 'reminder',
              automaticDays: days,
              status: 'processing',
              sentAt: FieldValue.serverTimestamp(),
            });
            return { invite, event };
          });
          if (!job) continue;
          const { event, invite } = job;
          let accepted = false;
          let rejected = false;
          try {
            await sendInvitationEmail(
              invite,
              {
                title: event.title,
                date: new Date(start).toISOString(),
                location: event.location,
                description: event.description,
                dresscode: event.dresscode,
                additionalInfo: event.additionalInfo,
              },
              'reminder',
              'Przypomnienie: ' + event.title,
              undefined,
              eventZone(event.timeZone),
              false
            );
            accepted = true;
            sent++;
          } catch (error) {
            rejected = isEmailRejection(error);
            functions.logger.warn('Brak potwierdzenia przypomnienia', { key });
          }
          const batch = db.batch();
          // Ambiguous outcomes retain the reservation until verified.
          if (accepted || rejected)
            batch.update(guestRef, {
              'manualEmail.reminder': marker(accepted ? 'sent' : 'failed'),
            });
          batch.update(ref, {
            status: accepted ? 'sent' : 'failed',
            sentAt: FieldValue.serverTimestamp(),
            errorMessage: accepted
              ? null
              : 'Nie potwierdzono wysyłki. Sprawdź historię u dostawcy.',
          });
          await batch.commit();
        } catch {
          functions.logger.error('Błąd przetwarzania przypomnienia', { key });
        }
      }
    }
  }
  return sent;
}

export const sendScheduledReminders = inEurope()
  .runWith({ timeoutSeconds: 300, maxInstances: 1, secrets: [MAIL_SECRET] })
  .pubsub.schedule('every 5 minutes')
  .onRun(async () => {
    await runReminders();
  });
