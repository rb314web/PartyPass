import { tr } from '../../i18n/tr';
import { sendEmailVerification } from 'firebase/auth';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from './callable';

import { auth, getFirebaseFunctions } from '../../config/firebase';
import { db } from '../../config/firestore';
import {
  Event,
  GuestInvitation,
  InvitationDelivery,
  InvitationKind,
  InvitationLogEntry,
  InvitationSendResult,
} from '../../types';
import { COLLECTIONS } from '../../types/firebase';

interface SendInvitationsPayload {
  dispatchId: string;
  eventId: string;
  includeQR: boolean;
  invitations: Array<{
    eventGuestId: string;
    previousDispatchId?: string;
    email: string;
    firstName: string;
    lastName: string;
    rsvpUrl: string;
  }>;
  kind: InvitationKind;
  subject: string;
  message?: string;
  event: {
    title: string;
    date: string;
    timeZone?: string;
    location: string;
    description?: string;
    dresscode?: string;
    additionalInfo?: string;
  };
}

function extractCallableError(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return tr('Nieznany błąd wysyłki e-mail');
  }

  const fb = error as { code?: string; message?: string };
  if (fb.message && fb.message !== 'internal') {
    return fb.message;
  }

  switch (fb.code) {
    case 'functions/not-found':
      return tr('Funkcja sendInvitations nie jest wdrożona na Firebase.');
    case 'functions/unauthenticated':
      return tr('Zaloguj się ponownie, aby wysłać zaproszenia.');
    case 'functions/permission-denied':
      return tr('Brak uprawnień do wysyłki zaproszeń dla tego wydarzenia.');
    case 'functions/failed-precondition':
      return tr('EmailJS nie jest skonfigurowany na serwerze (EMAILJS_*).');
    case 'functions/unavailable':
      return tr('Usługa wysyłki jest chwilowo niedostępna. Spróbuj za chwilę.');
    default:
      return fb.message || tr('Nie udało się wysłać e-maili przez Cloud Function.');
  }
}

function buildSkippedResults(
  invitations: GuestInvitation[]
): InvitationSendResult['results'] {
  return invitations
    .filter(inv => !inv.email?.trim())
    .map(inv => ({
      eventGuestId: inv.eventGuestId,
      status: 'skipped' as const,
      error: tr('Brak adresu e-mail'),
    }));
}

// Serwer czyta potwierdzenie z tokenu, który po kliknięciu linku bywa nieaktualny do godziny.
async function ensureVerifiedEmail() {
  const user = auth.currentUser;
  if (!user || (await user.getIdTokenResult()).claims.email_verified) return;
  await user.reload();
  if (user.emailVerified) {
    await user.getIdToken(true);
    return;
  }
  const resent = await sendEmailVerification(user).then(
    () => true,
    () => false
  );
  throw new Error(
    resent
      ? tr('Potwierdź adres e-mail, aby wysyłać zaproszenia. Nowy link wysłaliśmy na {{email}}.', { email: user.email })
      : tr('Potwierdź adres e-mail, aby wysyłać zaproszenia. Sprawdź skrzynkę {{email}} lub spróbuj ponownie za kilka minut.', { email: user.email })
  );
}

async function sendViaCloud(
  withEmail: GuestInvitation[],
  invitations: GuestInvitation[],
  event: Event,
  delivery: InvitationDelivery
): Promise<InvitationSendResult> {
  await ensureVerifiedEmail();
  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<SendInvitationsPayload, InvitationSendResult>(
    functions,
    'sendInvitations',
    { timeout: 310000 }
  );

  const payload = {
    dispatchId: delivery.dispatchId ?? crypto.randomUUID(),
    eventId: event.id,
    includeQR: delivery.includeQR === true,
    invitations: withEmail.map(inv => ({
      eventGuestId: inv.eventGuestId,
      previousDispatchId: inv.manualEmail?.[delivery.kind ?? 'invitation']?.id,
      email: inv.email.trim(),
      firstName: inv.firstName,
      lastName: inv.lastName,
      rsvpUrl: inv.rsvpUrl,
    })),
    kind: delivery.kind ?? 'invitation',
    subject: delivery.subject ?? `Zaproszenie na ${event.title}`,
    message: delivery.message,
    event: {
      title: event.title,
      date: event.date.toISOString(),
      timeZone: event.timeZone,
      location: event.location,
      description: event.description,
      dresscode: event.dresscode,
      additionalInfo: event.additionalInfo,
    },
  };
  const results: InvitationSendResult['results'] = [];
  for (let offset = 0; offset < withEmail.length; offset += 10) {
    const batch = payload.invitations.slice(offset, offset + 10);
    const request = { ...payload, invitations: batch };
    delivery.onBatchStart?.(batch.map(invitation => invitation.eventGuestId));
    try {
      const response = await callable(request).catch(error => {
        // Reuse the same dispatch id after lost transport acknowledgements.
        if (
          ['functions/deadline-exceeded', 'functions/unavailable'].includes(
            error?.code
          )
        )
          return callable(request);
        throw error;
      });
      results.push(...response.data.results);
    } catch (error) {
      const message = extractCallableError(error);
      if (!offset && batch.length === withEmail.length)
        throw new Error(message);
      results.push(
        ...batch.map(inv => ({
          eventGuestId: inv.eventGuestId,
          status: 'failed' as const,
          retryable: false,
          error:
            tr('Nie potwierdzono wysyłki. Sprawdź historię u dostawcy. ') + message,
        }))
      );
      results.push(
        ...payload.invitations.slice(offset + batch.length).map(inv => ({
          eventGuestId: inv.eventGuestId,
          status: 'failed' as const,
          notStarted: true,
          error: tr('Nie rozpoczęto wysyłki.'),
        }))
      );
      break;
    }
  }
  results.push(...buildSkippedResults(invitations));
  const count = (status: 'sent' | 'failed' | 'skipped') =>
    results.filter(item => item.status === status).length;
  return {
    sent: count('sent'),
    failed: count('failed'),
    skipped: count('skipped'),
    results,
  };
}

export class InvitationService {
  static async sendEmailInvitations(
    invitations: GuestInvitation[],
    event: Event,
    delivery: InvitationDelivery
  ): Promise<InvitationSendResult> {
    const withEmail = invitations.filter(inv => inv.email?.trim());
    const skippedNoEmail = invitations.length - withEmail.length;

    if (withEmail.length === 0) {
      return {
        sent: 0,
        failed: 0,
        skipped: skippedNoEmail,
        results: invitations.map(inv => ({
          eventGuestId: inv.eventGuestId,
          status: 'skipped' as const,
          error: tr('Brak adresu e-mail'),
        })),
      };
    }

    try {
      return await sendViaCloud(withEmail, invitations, event, delivery);
    } catch (error) {
      throw new Error(extractCallableError(error));
    }
  }

  static async hasSentInvitation(userId: string, eventId: string) {
    const result = await getDocs(
      query(
        collection(db, COLLECTIONS.INVITATION_LOGS),
        where('userId', '==', userId),
        where('eventId', '==', eventId),
        where('status', '==', 'sent'),
        limit(1)
      )
    );
    return !result.empty;
  }

  static async getInvitationLogsForEvent(
    eventId: string,
    maxEntries?: number
  ): Promise<InvitationLogEntry[]> {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error(tr('Zaloguj się, aby zobaczyć historię wysyłek.'));
    const logsQuery = query(
      collection(db, COLLECTIONS.INVITATION_LOGS),
      where('userId', '==', userId),
      where('eventId', '==', eventId),
      orderBy('sentAt', 'desc'),
      ...(maxEntries ? [limit(maxEntries)] : [])
    );

    const snapshot = await getDocs(logsQuery);
    return snapshot.docs.map(docSnap => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        eventId: data.eventId,
        userId: data.userId,
        eventGuestId: data.eventGuestId,
        guestName: data.guestName,
        recipient: data.recipient,
        channel: data.channel,
        kind: data.kind,
        status: data.status,
        errorMessage: data.errorMessage,
        sentAt: data.sentAt?.toDate?.() ?? new Date(data.sentAt),
      };
    });
  }

  static getLastSentByGuest(logs: InvitationLogEntry[]): Map<string, Date> {
    const map = new Map<string, Date>();
    for (const log of logs) {
      if (log.status !== 'sent') continue;
      if (!map.has(log.eventGuestId)) {
        map.set(log.eventGuestId, log.sentAt);
      }
    }
    return map;
  }
}
