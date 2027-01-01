import { createHash } from 'crypto';
import { dailyEmailLimit } from './effectivePlan';
import { invitationMail } from './mailTemplates';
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
import * as functions from 'firebase-functions';
import { fromApp } from './region';
import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { assertOpen, eventZone } from './delivery';
import QRCode from 'qrcode';

const db = admin.firestore();

type InvitationKind = 'invitation' | 'reminder';

interface InvitationPayload {
  previousDispatchId?: string;
  eventGuestId: string;
  email: string;
  firstName: string;
  lastName: string;
  rsvpUrl: string;
}

interface SendInvitationsRequest {
  dispatchId: string;
  includeQR?: boolean;
  eventId: string;
  invitations: InvitationPayload[];
  kind: InvitationKind;
  subject: string;
  message?: string;
  event: {
    timeZone?: string;
    title: string;
    date: string;
    location: string;
    description?: string;
    dresscode?: string;
    additionalInfo?: string;
  };
}

interface SendResultItem {
  retryable?: boolean;
  eventGuestId: string;
  status: 'sent' | 'failed' | 'skipped';
  error?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatEventDate(isoDate: string, timeZone: string): string {
  try {
    return new Date(isoDate).toLocaleDateString('pl-PL', {
      timeZone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoDate;
  }
}

async function verifyEventOwnership(eventId: string, userId: string) {
  const eventSnap = await db.collection('events').doc(eventId).get();
  if (!eventSnap.exists) {
    throw new functions.https.HttpsError(
      'not-found',
      'Wydarzenie nie istnieje'
    );
  }
  if (eventSnap.data()?.userId !== userId) {
    throw new functions.https.HttpsError(
      'permission-denied',
      'Brak uprawnień do tego wydarzenia'
    );
  }
  const event = eventSnap.data()!;
  assertOpen(event);
  return event;
}

function changedEvent(
  expected: SendInvitationsRequest['event'],
  current: FirebaseFirestore.DocumentData
) {
  const fields = [
    'title',
    'location',
    'description',
    'dresscode',
    'additionalInfo',
  ] as const;
  return (
    fields.some(field => (expected[field] ?? '') !== (current[field] ?? '')) ||
    Date.parse(expected.date) !== current.date.toMillis() ||
    eventZone(expected.timeZone) !== eventZone(current.timeZone)
  );
}

export async function sendInvitationEmail(
  invitation: InvitationPayload,
  event: SendInvitationsRequest['event'],
  kind: InvitationKind,
  subject: string,
  message: string | undefined,
  timeZone: string,
  includeQR: boolean
): Promise<void> {
  const defaultMessage =
    kind === 'reminder'
      ? `Przypominamy o wydarzeniu "${event.title}". Prosimy o potwierdzenie obecności.`
      : `Zostałeś zaproszony na wydarzenie "${event.title}".`;

  // Poczta blokuje obrazy osadzone w treści, więc kod QR jest załącznikiem.
  const qr = includeQR
    ? await QRCode.toBuffer(invitation.rsvpUrl, { width: 320 })
    : null;
  await sendMail({
    to: invitation.email,
    name: `${invitation.firstName} ${invitation.lastName}`.trim(),
    subject,
    ...invitationMail({
      name: invitation.firstName.trim(),
      message: message?.trim().slice(0, 5000) || defaultMessage,
      event,
      date: formatEventDate(event.date, timeZone),
      url: invitation.rsvpUrl,
      qr: !!qr,
    }),
    ...(qr
      ? {
          attachment: [{ name: 'kod-qr.png', content: qr.toString('base64') }],
        }
      : {}),
  });
}

async function logInvitation(params: {
  eventId: string;
  userId: string;
  eventGuestId: string;
  guestName: string;
  recipient: string;
  kind: InvitationKind;
  status: 'sent' | 'failed' | 'skipped';
  errorMessage?: string;
}): Promise<void> {
  await db
    .collection('invitationLogs')
    .add({
      eventId: params.eventId,
      userId: params.userId,
      eventGuestId: params.eventGuestId,
      guestName: params.guestName,
      recipient: params.recipient,
      channel: 'email',
      kind: params.kind,
      status: params.status,
      errorMessage: params.errorMessage ?? null,
      sentAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {
      functions.logger.warn('Nie zapisano historii wysyłki zaproszenia');
    });
}

async function markGuestInvited(eventGuestId: string): Promise<void> {
  await db.collection('guests').doc(eventGuestId).update({
    lastInvitationSentAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

export const sendInvitations = fromApp()
  .runWith({ timeoutSeconds: 300, secrets: [MAIL_SECRET] })
  .https.onCall(async (data: SendInvitationsRequest, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        'unauthenticated',
        'Wymagane zalogowanie'
      );
    }

    if (context.auth.token?.email_verified !== true) {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Potwierdź swój adres e-mail, aby wysyłać zaproszenia.',
        { reason: 'email-unverified' }
      );
    }

    if (!data?.eventId || !Array.isArray(data.invitations)) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'Nieprawidłowe dane zaproszeń'
      );
    }

    if (data.invitations.length === 0) {
      return { sent: 0, failed: 0, skipped: 0, results: [] };
    }

    if (!/^[a-zA-Z0-9_-]{16,80}$/.test(data.dispatchId || '')) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'Odśwież aplikację przed wysyłką.'
      );
    }
    if (data.invitations.length > 10) {
      throw new functions.https.HttpsError(
        'invalid-argument',
        'Maksymalnie 10 zaproszeń w partii'
      );
    }

    const userId = context.auth.uid;
    await verifyEventOwnership(data.eventId, userId);

    if (!mailConfigured()) {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Wysyłka e-maili nie jest jeszcze skonfigurowana.'
      );
    }

    const baseUrl = getAppBaseUrl();
    if (!baseUrl.startsWith('https://')) {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Adres aplikacji nie jest skonfigurowany na serwerze (APP_BASE_URL)'
      );
    }

    const subject =
      data.subject?.trim() ||
      (data.kind === 'reminder'
        ? `Przypomnienie: ${data.event.title}`
        : `Zaproszenie na ${data.event.title}`);

    const results: SendResultItem[] = [];
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (let i = 0; i < data.invitations.length; i++) {
      const invitation = data.invitations[i];
      const guestName = `${invitation.firstName} ${invitation.lastName}`.trim();

      if (!invitation.email?.trim() || !EMAIL_REGEX.test(invitation.email)) {
        skipped++;
        const error = 'Nieprawidłowy lub brakujący adres e-mail';
        results.push({
          eventGuestId: invitation.eventGuestId,
          status: 'skipped',
          error,
        });
        await logInvitation({
          eventId: data.eventId,
          userId,
          eventGuestId: invitation.eventGuestId,
          guestName,
          recipient: invitation.email || '',
          kind: data.kind ?? 'invitation',
          status: 'skipped',
          errorMessage: error,
        });
        continue;
      }

      const key = createHash('sha256')
        .update(
          JSON.stringify([
            userId,
            data.eventId,
            data.dispatchId,
            invitation.eventGuestId,
          ])
        )
        .digest('hex');
      const dispatch = db.collection('emailDispatches').doc(key);
      const guestRef = db.collection('guests').doc(invitation.eventGuestId);
      const eventRef = db.collection('events').doc(data.eventId);
      const kind = data.kind === 'reminder' ? 'reminder' : 'invitation';
      const field = 'manualEmail.' + kind;
      const marker = (status: string) => ({
        id: data.dispatchId,
        status,
        at: FieldValue.serverTimestamp(),
      });
      const finalize = async (status: 'sent' | 'failed') => {
        const batch = db.batch();
        batch.update(dispatch, { status });
        batch.update(guestRef, { [field]: marker(status) });
        await batch.commit();
      };
      let reserved = false;
      try {
        // Klient wskazuje tylko token. Adres w wiadomości zawsze buduje serwer.
        const token = decodeURIComponent(
          new URL(invitation.rsvpUrl).pathname.split('/').pop() || ''
        );
        const links = await db
          .collection('rsvpTokens')
          .where('token', '==', token)
          .limit(1)
          .get();
        const reservation = await db.runTransaction(
          async tx => {
            const snapshot = await tx.get(dispatch);
            if (snapshot.exists)
              return { prior: String(snapshot.get('status') || 'pending') };
            const current = (await tx.get(eventRef)).data();
            if (!current || current.userId !== userId)
              return { skip: 'Wydarzenie niedostępne.' };
            assertOpen(current);
            if (changedEvent(data.event, current))
              return {
                skip: 'Dane wydarzenia zmieniły się. Odśwież stronę i sprawdź treść.',
              };
            const guest = (await tx.get(guestRef)).data();
            if (!guest || guest.eventId !== data.eventId)
              return { skip: 'Gość nie należy do wydarzenia.' };
            if (
              kind === 'reminder' &&
              guest.status &&
              guest.status !== 'pending'
            )
              return { skip: 'Gość już odpowiedział.' };
            const previous = guest.manualEmail?.[kind];
            if (previous?.status === 'pending')
              return {
                skip: 'Wysyłka trwa lub wynik jest nieznany. Sprawdź historię u dostawcy.',
              };
            if (
              previous?.status === 'sent' &&
              invitation.previousDispatchId !== previous.id
            )
              return { skip: 'Wiadomość została już wysłana. Odśwież listę.' };
            const person = guest.contactId
              ? (
                  await tx.get(db.collection('contacts').doc(guest.contactId))
                ).data()
              : guest;
            if (
              !person ||
              (guest.contactId && person.userId !== userId) ||
              !person.email?.trim() ||
              person.email.trim() !== invitation.email.trim()
            )
              return {
                skip: 'Adres e-mail zmienił się. Odśwież listę i potwierdź odbiorcę.',
              };
            const link = links.empty
              ? null
              : (await tx.get(links.docs[0].ref)).data();
            if (
              !link ||
              link.token !== token ||
              link.eventId !== data.eventId ||
              (link.eventGuestId || link.guestId) !== invitation.eventGuestId ||
              (link.expiresAt && link.expiresAt.toMillis() <= Date.now())
            )
              return {
                skip: 'Link RSVP jest nieaktywny. Odśwież zaproszenia.',
              };
            const day = new Date().toISOString().slice(0, 10);
            const quota = db.collection('emailUsage').doc(day + '-' + userId);
            const profile = (
              await tx.get(db.collection('users').doc(userId))
            ).data();
            const used = (await tx.get(quota)).data()?.count || 0;
            const limit = dailyEmailLimit(profile);
            if (used >= limit)
              return {
                skip: `Osiągnięto dzienny limit ${limit} e-maili. Spróbuj ponownie jutro.`,
              };
            const service = nextServiceUsage(await tx.get(serviceQuota()));
            if (!service) return { skip: SERVICE_LIMIT };
            tx.set(serviceQuota(), service);
            tx.set(quota, { userId, count: used + 1 });
            tx.create(dispatch, {
              userId,
              status: 'pending',
              createdAt: FieldValue.serverTimestamp(),
            });
            tx.update(guestRef, { [field]: marker('pending') });
            return { current, person };
            // Licznik serwisu jest wspólny dla wszystkich organizatorów.
          },
          { maxAttempts: 10 }
        );
        if (reservation.skip) {
          skipped++;
          results.push({
            eventGuestId: invitation.eventGuestId,
            status: 'skipped',
            error: reservation.skip,
          });
          continue;
        }
        const prior = reservation.prior;
        if (prior === 'sent') {
          sent++;
          results.push({
            eventGuestId: invitation.eventGuestId,
            status: 'sent',
          });
          continue;
        }
        if (prior) {
          failed++;
          results.push({
            eventGuestId: invitation.eventGuestId,
            status: 'failed',
            retryable: prior === 'failed',
            error:
              prior === 'failed'
                ? 'Wysyłka odrzucona.'
                : 'Nieznany wynik. Sprawdź historię u dostawcy przed ponowną wysyłką.',
          });
          continue;
        }
        const { current, person } = reservation;
        if (!current || !person)
          throw new Error('Nie udało się potwierdzić odbiorcy.');
        reserved = true;
        await sendInvitationEmail(
          {
            ...invitation,
            rsvpUrl: baseUrl + '/rsvp/' + encodeURIComponent(token),
            email: person.email.trim(),
            firstName: person.firstName || '',
            lastName: person.lastName || '',
          },
          {
            title: current.title,
            location: current.location,
            description: current.description,
            dresscode: current.dresscode,
            additionalInfo: current.additionalInfo,
            date: current.date.toDate().toISOString(),
          },
          data.kind ?? 'invitation',
          subject,
          data.message,
          eventZone(current.timeZone),
          data.includeQR === true
        );
        await finalize('sent').catch(() =>
          functions.logger.warn('Nie zapisano potwierdzenia wysyłki e-mail')
        );
        sent++;
        results.push({ eventGuestId: invitation.eventGuestId, status: 'sent' });
      } catch (error: unknown) {
        failed++;
        const unknown = reserved && !isEmailRejection(error);
        if (reserved && !unknown) {
          await finalize('failed').catch(() =>
            functions.logger.warn('Nie zapisano odmowy dostawcy poczty')
          );
        }
        const errorMessage = unknown
          ? 'Nieznany wynik. Sprawdź historię u dostawcy przed ponowną wysyłką.'
          : reserved
            ? rejectionText(error)
            : error instanceof Error
              ? error.message
              : 'Nieznany błąd wysyłki';
        results.push({
          eventGuestId: invitation.eventGuestId,
          status: 'failed',
          error: errorMessage,
          ...(unknown ? { retryable: false } : {}),
        });
      }

      // A metadata write cannot undo a message already accepted by the provider.
      const outcome = results[results.length - 1];
      if (outcome.status === 'sent') {
        await markGuestInvited(invitation.eventGuestId).catch(() => {
          functions.logger.warn('Nie zapisano daty wysłania zaproszenia');
        });
      }
      await logInvitation({
        eventId: data.eventId,
        userId,
        eventGuestId: invitation.eventGuestId,
        guestName,
        recipient: invitation.email,
        kind: data.kind ?? 'invitation',
        status: outcome.status,
        errorMessage: outcome.error,
      });
    }

    return { sent, failed, skipped, results };
  });
