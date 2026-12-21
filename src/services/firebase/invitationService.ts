import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import EmailService from '../emailService';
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
  eventId: string;
  invitations: Array<{
    eventGuestId: string;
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
    location: string;
    description?: string;
    dresscode?: string;
    additionalInfo?: string;
  };
}

function extractCallableError(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return 'Nieznany błąd wysyłki e-mail';
  }

  const fb = error as { code?: string; message?: string };
  if (fb.message && fb.message !== 'internal') {
    return fb.message;
  }

  switch (fb.code) {
    case 'functions/not-found':
      return 'Funkcja sendInvitations nie jest wdrożona na Firebase.';
    case 'functions/unauthenticated':
      return 'Zaloguj się ponownie, aby wysłać zaproszenia.';
    case 'functions/permission-denied':
      return 'Brak uprawnień do wysyłki zaproszeń dla tego wydarzenia.';
    case 'functions/failed-precondition':
      return 'EmailJS nie jest skonfigurowany na serwerze (firebase functions:config:set emailjs.*).';
    case 'functions/unavailable':
      return 'Usługa wysyłki jest chwilowo niedostępna. Spróbuj za chwilę.';
    default:
      return fb.message || 'Nie udało się wysłać e-maili przez Cloud Function.';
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
      error: 'Brak adresu e-mail',
    }));
}

async function sendViaCloud(
  withEmail: GuestInvitation[],
  invitations: GuestInvitation[],
  event: Event,
  delivery: InvitationDelivery
): Promise<InvitationSendResult> {
  const functions = await getFirebaseFunctions();
  const callable = httpsCallable<SendInvitationsPayload, InvitationSendResult>(
    functions,
    'sendInvitations',
    { timeout: 310000 }
  );

  const result = await callable({
    eventId: event.id,
    invitations: withEmail.map(inv => ({
      eventGuestId: inv.eventGuestId,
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
      location: event.location,
      description: event.description,
      dresscode: event.dresscode,
      additionalInfo: event.additionalInfo,
    },
  });

  const data = result.data;
  const skippedNoEmail = invitations.length - withEmail.length;

  return {
    sent: data.sent,
    failed: data.failed,
    skipped: data.skipped + skippedNoEmail,
    results: [...data.results, ...buildSkippedResults(invitations)],
  };
}

export class InvitationService {
  static getEmailSetupStatus() {
    return EmailService.getConfigurationStatus();
  }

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
          error: 'Brak adresu e-mail',
        })),
      };
    }

    // Once delivery starts, never resubmit the batch through a second channel.
    if (EmailService.isConfigured()) {
      const results = await EmailService.sendBulkInvitationEmails(
        withEmail,
        event,
        delivery,
        1200
      );
      return {
        sent: results.filter(item => item.status === 'sent').length,
        failed: results.filter(item => item.status === 'failed').length,
        skipped: skippedNoEmail,
        results: [...results, ...buildSkippedResults(invitations)],
      };
    }

    try {
      return await sendViaCloud(withEmail, invitations, event, delivery);
    } catch (error) {
      throw new Error(extractCallableError(error));
    }
  }

  static async hasSentInvitation(userId: string, eventId: string) {
    const result = await getDocs(query(
      collection(db, COLLECTIONS.INVITATION_LOGS),
      where('userId', '==', userId),
      where('eventId', '==', eventId),
      where('status', '==', 'sent'),
      limit(1)
    ));
    return !result.empty;
  }

  static async getInvitationLogsForEvent(
    eventId: string,
    maxEntries = 50
  ): Promise<InvitationLogEntry[]> {
    const userId = auth.currentUser?.uid;
    if (!userId) throw new Error('Zaloguj się, aby zobaczyć historię wysyłek.');
    const logsQuery = query(
      collection(db, COLLECTIONS.INVITATION_LOGS),
      where('userId', '==', userId),
      where('eventId', '==', eventId),
      orderBy('sentAt', 'desc'),
      limit(maxEntries)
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
