import { tr } from '../../i18n/tr';
import { getIntlLocale } from '../../utils/locale';
// services/firebase/newRSVPService.ts
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  query,
  where,
  Timestamp,
  type QueryDocumentSnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { httpsCallable } from './callable';
import { getRsvpResponseDeadline, isRsvpDeadlinePassed } from '../../utils/rsvpEventHelpers';
import { getFirebaseFunctions } from '../../config/firebase';
import { db } from '../../config/firestore';
import {
  EventGuest,
  Contact,
  Event,
  GuestStatus,
  RSVPToken,
  RSVPResponse,
  GuestInvitation,
  InvitationDelivery,
  InvitationSendResult,
} from '../../types';
import { COLLECTIONS } from '../../types/firebase';
import { EventGuestService } from './eventGuestService';
import { InvitationService } from './invitationService';
import {
  isRSVPTokenActive,
  parseFirestoreDate,
} from '../../utils/rsvpTokenUtils';

import { eventZone } from '../../utils/eventWallTime';

export type InvitationEvent = Pick<
  Event,
  | 'timeZone'
  | 'title'
  | 'coverPattern'
  | 'description'
  | 'date'
  | 'rsvpDeadline'
  | 'location'
  | 'latitude'
  | 'longitude'
  | 'dresscode'
  | 'additionalInfo'
  | 'organizerEmail'
  | 'organizerPhone'
  | 'allowPlusOne'
  | 'requireRSVP'
>;

/** Dane pokazywane, gdy nie można już odpowiedzieć na zaproszenie. */
export type ClosedInvitation = Pick<
  InvitationEvent,
  | 'timeZone'
  | 'title'
  | 'date'
  | 'location'
  | 'organizerEmail'
  | 'organizerPhone'
> & { status: GuestStatus };

export class InvitationChangedError extends Error {}
export class ReplyChangedError extends Error {}

export class NewRSVPService {
  private static readonly RSVP_TOKENS_COLLECTION = 'rsvpTokens';
  private static readonly BASE_URL =
    process.env.REACT_APP_BASE_URL ||
    globalThis.location?.origin ||
    'http://localhost:3000';

  private static async getInvitationDeadline(eventId: string): Promise<Date> {
    const event = (await getDoc(doc(db, COLLECTIONS.EVENTS, eventId))).data();
    const date = parseFirestoreDate(event?.date);
    if (!date || event?.status === 'cancelled' || event?.status === 'completed')
      throw new Error(tr('Wydarzenie nie jest dostępne.'));
    const { date: deadline } = getRsvpResponseDeadline({
      date,
      rsvpDeadline: parseFirestoreDate(event?.rsvpDeadline),
    });
    if (isRsvpDeadlinePassed(deadline)) throw new Error(tr('Termin RSVP minął.'));
    return deadline;
  }

  static async generateRSVPToken(
    eventGuestId: string,
    eventId: string,
    deadline?: Date
  ): Promise<RSVPToken> {
    try {
      const expiresAt = deadline ?? (await this.getInvitationDeadline(eventId));
      if (+expiresAt <= Date.now()) throw new Error(tr('Termin RSVP minął.'));
      const token = this.generateUniqueToken();
      const now = new Date();

      const rsvpTokenData = {
        eventGuestId,
        eventId,
        token,
        isUsed: false,
        createdAt: Timestamp.fromDate(now),
        expiresAt: Timestamp.fromDate(expiresAt),
      };

      const docRef = await addDoc(
        collection(db, this.RSVP_TOKENS_COLLECTION),
        rsvpTokenData
      );

      return {
        id: docRef.id,
        eventGuestId,
        eventId,
        token,
        isUsed: false,
        createdAt: now,
        expiresAt,
      };
    } catch (error: any) {
      throw new Error(tr('Błąd podczas generowania tokenu RSVP: {{message}}', { message: error.message }));
    }
  }

  /**
   * Pobiera token RSVP po tokenie
   */
  private static async readInvitation(token: string) {
    type Preview = {
      event:
        | (Omit<InvitationEvent, 'date' | 'rsvpDeadline'> & {
            date: number;
            rsvpDeadline: number | null;
          })
        | null;
      eventPassed?: boolean;
      cancelled?: boolean;
      closed?: (Omit<ClosedInvitation, 'date'> & { date: number }) | null;
      meta: {
        id: string;
        eventGuestId: string;
        eventId: string;
        token: string;
        createdAt: number;
        isUsed: boolean;
        expiresAt: number | null;
      };
      guest:
        | (Omit<
            EventGuest,
            | 'id'
            | 'eventId'
            | 'invitedAt'
            | 'respondedAt'
            | 'createdAt'
            | 'updatedAt'
          > & {
            invitedAt?: number;
            respondedAt?: number;
            createdAt?: number;
            updatedAt?: number;
          })
        | null;
    };
    const read = httpsCallable<{ token: string }, Preview | null>(
      await getFirebaseFunctions(),
      'readInvitation'
    );
    const { data } = await read({ token });
    if (data === null) return null;
    // Niepełna odpowiedź starszej funkcji nie oznacza wygaśnięcia zaproszenia.
    if (
      !data?.meta ||
      data.event === undefined ||
      data.guest === undefined ||
      (data.event === null) !== (data.guest === null)
    ) {
      throw new Error(tr('Niepełna odpowiedź usługi RSVP.'));
    }
    const rsvpToken: RSVPToken = {
      ...data.meta,
      createdAt: new Date(data.meta.createdAt),
      expiresAt:
        data.meta.expiresAt != null ? new Date(data.meta.expiresAt) : undefined,
    };
    return {
      rsvpToken,
      guest: data.guest,
      event: data.event,
      eventPassed: data.eventPassed,
      cancelled: data.cancelled,
      closed: data.closed
        ? { ...data.closed, date: new Date(data.closed.date) }
        : undefined,
    };
  }

  static async getRSVPToken(token: string): Promise<RSVPToken | null> {
    return (await this.readInvitation(token))?.rsvpToken ?? null;
  }

  /**
   * Waliduje token RSVP
   */
  static async validateRSVPToken(
    token: string
  ): Promise<{ valid: boolean; reason?: string }> {
    try {
      const preview = await this.readInvitation(token);
      if (!preview) return { valid: false, reason: tr('Token nie istnieje') };
      if (!preview.guest || !preview.event) {
        return {
          valid: false,
          reason: tr('Termin na przesłanie odpowiedzi minął'),
        };
      }

      return { valid: true };
    } catch (error) {
      return { valid: false, reason: tr('Błąd podczas walidacji tokenu') };
    }
  }

  /**
   * Pobiera dane gościa i wydarzenia na podstawie tokenu
   */
  static async getRSVPData(token: string): Promise<{
    eventGuest: (EventGuest & { contact: Contact }) | null;
    event: InvitationEvent | null;
    eventPassed?: boolean;
    cancelled?: boolean;
    closed?: ClosedInvitation;
    rsvpToken: RSVPToken;
  } | null> {
    const preview = await this.readInvitation(token);
    if (!preview) return null;
    const { rsvpToken, guest, event: details } = preview;
    if (!guest || !details) {
      const { eventPassed, cancelled, closed } = preview;
      return {
        eventGuest: null,
        event: null,
        eventPassed,
        cancelled,
        closed,
        rsvpToken,
      };
    }
    const event: InvitationEvent = {
      ...details,
      date: new Date(details.date),
      rsvpDeadline:
        details.rsvpDeadline == null
          ? undefined
          : new Date(details.rsvpDeadline),
    };

    const createdAt = new Date(guest.createdAt ?? 0);
    const contact: Contact = {
      id: '',
      userId: '',
      firstName: guest.firstName,
      lastName: guest.lastName,
      email: guest.email,
      phone: guest.phone,
      dietaryRestrictions: guest.dietaryRestrictions,
      createdAt,
    };
    const eventGuest = {
      ...guest,
      id: rsvpToken.eventGuestId,
      eventId: rsvpToken.eventId,
      contact,
      createdAt,
      invitedAt: new Date(guest.invitedAt ?? createdAt.getTime()),
      respondedAt: guest.respondedAt ? new Date(guest.respondedAt) : undefined,
      updatedAt: guest.updatedAt ? new Date(guest.updatedAt) : undefined,
      rsvpToken: token,
    };
    return {
      eventGuest: eventGuest as EventGuest & { contact: Contact },
      event,
      rsvpToken,
    };
  }

  /**
   * Przetwarza odpowiedź RSVP przez Cloud Functions.
   */
  static async processRSVPResponse(
    token: string,
    response: RSVPResponse
  ): Promise<void> {
    try {
      const functions = await getFirebaseFunctions();
      const callable = httpsCallable<
        { token: string; response: RSVPResponse },
        { success: boolean }
      >(functions, 'processRSVPResponse');

      await callable({ token, response });
    } catch (error: unknown) {
      const reason = (error as { details?: { reason?: string } })?.details?.reason;
      if (reason === 'reply-changed') throw new ReplyChangedError();
      if (reason === 'party-changed')
        throw new InvitationChangedError(tr('Skład zaproszenia się zmienił.'));
      throw new Error(this.formatRsvpError(error));
    }
  }

  private static formatRsvpError(error: unknown): string {
    const err = error as { message?: string; code?: string; details?: unknown };
    const code = err?.code?.replace(/^functions\//, '') ?? '';
    const message = (err?.message ?? '').trim();

    if (
      message &&
      message !== 'internal' &&
      !message.startsWith('FirebaseError')
    ) {
      return message.includes('Błąd podczas przetwarzania')
        ? message
        : tr('Błąd podczas przetwarzania odpowiedzi RSVP: {{message}}', { message });
    }

    const friendly: Record<string, string> = {
      'invalid-argument': tr('Nieprawidłowe dane odpowiedzi RSVP'),
      'not-found': tr('Link RSVP jest nieprawidłowy lub wygasł'),
      'failed-precondition': tr('Termin na przesłanie odpowiedzi minął'),
      'permission-denied': tr('Brak uprawnień do zapisu odpowiedzi'),
      internal:
        tr('Serwer RSVP jest chwilowo niedostępny. Spróbuj ponownie za chwilę.'),
      unavailable: tr('Serwer RSVP jest chwilowo niedostępny'),
    };

    return (
      friendly[code] ||
      tr('Nie udało się zapisać odpowiedzi RSVP. Spróbuj ponownie.')
    );
  }

  /**
   * Generuje link RSVP
   */
  static generateRSVPUrl(token: string): string {
    return `${this.BASE_URL}/rsvp/${token}`;
  }

  /**
   * Generuje kod QR dla linku RSVP
   */
  static async generateQRCode(token: string): Promise<string> {
    try {
      const url = this.generateRSVPUrl(token);
      const { default: QRCode } = await import('qrcode');
      const qrCodeDataUrl = await QRCode.toDataURL(url, {
        width: 640,
        margin: 4,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      });
      return qrCodeDataUrl;
    } catch (error: any) {
      throw new Error(tr('Nie udało się wygenerować kodu QR'));
    }
  }

  /**
   * Pobiera lub generuje token RSVP dla EventGuest i zwraca link oraz QR kod
   */
  static async getRSVPLinkAndQR(
    eventGuestId: string,
    eventId: string
  ): Promise<{ rsvpUrl: string; qrCode: string; token: string }> {
    try {
      const deadline = await this.getInvitationDeadline(eventId);
      let rsvpToken = await this.getActiveRSVPTokenForEventGuest(
        eventGuestId,
        eventId,
        deadline
      );

      if (!rsvpToken) {
        rsvpToken = await this.generateRSVPToken(
          eventGuestId,
          eventId,
          deadline
        );
      }

      const rsvpUrl = this.generateRSVPUrl(rsvpToken.token);
      const qrCode = await this.generateQRCode(rsvpToken.token);

      return {
        rsvpUrl,
        qrCode,
        token: rsvpToken.token,
      };
    } catch (error: any) {
      throw new Error(tr('Błąd podczas generowania linku RSVP: {{message}}', { message: error.message }));
    }
  }

  /**
   * Tworzy zaproszenia dla wszystkich gości wydarzenia
   */
  static async generateInvitationsForEvent(
    eventId: string
  ): Promise<GuestInvitation[]> {
    try {
      const eventGuests = await EventGuestService.getEventGuests(eventId);
      if (!eventGuests.length) return [];

      // Odczytujemy termin i istniejące linki raz dla całej listy.
      const [deadline, snapshot] = await Promise.all([
        this.getInvitationDeadline(eventId),
        getDocs(
          query(
            collection(db, this.RSVP_TOKENS_COLLECTION),
            where('eventId', '==', eventId)
          )
        ),
      ]);
      const active = new Map<string, RSVPToken>();
      for (const document of snapshot.docs) {
        const token = this.mapTokenDocument(document);
        const id = token.eventGuestId || token.guestId;
        if (
          !id ||
          !isRSVPTokenActive(token) ||
          (token.expiresAt && token.expiresAt < deadline)
        )
          continue;
        const previous = active.get(id);
        if (!previous || token.createdAt > previous.createdAt)
          active.set(id, token);
      }
      const invitations: GuestInvitation[] = [];
      for (const eventGuest of eventGuests) {
        if (eventGuest.invitationConflict) continue;
        const rsvpToken =
          active.get(eventGuest.id) ??
          (await this.generateRSVPToken(eventGuest.id, eventId, deadline));

        const rsvpUrl = this.generateRSVPUrl(rsvpToken.token);

        invitations.push({
          eventGuestId: eventGuest.id,
          contactId: eventGuest.contactId,
          email: eventGuest.contact?.email ?? eventGuest.email ?? '',
          phone: eventGuest.contact?.phone ?? eventGuest.phone,
          phoneConflict: eventGuest.phoneConflict,
          firstName: eventGuest.contact?.firstName ?? eventGuest.firstName,
          lastName: eventGuest.contact?.lastName ?? eventGuest.lastName,
          status: eventGuest.status,
          rsvpToken: rsvpToken.token,
          rsvpUrl,
          manualEmail: eventGuest.manualEmail,
        });
      }

      return invitations;
    } catch (error: any) {
      throw new Error(tr('Błąd podczas generowania zaproszeń: {{message}}', { message: error.message }));
    }
  }

  /**
   * Najnowszy aktywny token RSVP dla jednego gościa, również po odpowiedzi.
   */
  private static async getActiveRSVPTokenForEventGuest(
    eventGuestId: string,
    eventId: string,
    deadline: Date
  ): Promise<RSVPToken | null> {
    try {
      const byEventGuestId = query(
        collection(db, this.RSVP_TOKENS_COLLECTION),
        where('eventId', '==', eventId),
        where('eventGuestId', '==', eventGuestId)
      );
      const byGuestId = query(
        collection(db, this.RSVP_TOKENS_COLLECTION),
        where('eventId', '==', eventId),
        where('guestId', '==', eventGuestId)
      );

      const [eventGuestSnap, guestIdSnap] = await Promise.all([
        getDocs(byEventGuestId),
        getDocs(byGuestId),
      ]);

      const seen = new Set<string>();
      const tokens: RSVPToken[] = [];

      for (const docSnap of [...eventGuestSnap.docs, ...guestIdSnap.docs]) {
        if (seen.has(docSnap.id)) continue;
        seen.add(docSnap.id);
        tokens.push(this.mapTokenDocument(docSnap));
      }

      if (tokens.length === 0) {
        return null;
      }

      tokens.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return (
        tokens.find(
          t => isRSVPTokenActive(t) && (!t.expiresAt || t.expiresAt >= deadline)
        ) ?? null
      );
    } catch (error: any) {
      console.error('Błąd podczas pobierania tokenu RSVP:', error);
      return null;
    }
  }

  private static mapTokenDocument(
    tokenDoc: QueryDocumentSnapshot<DocumentData>
  ): RSVPToken {
    const tokenData = tokenDoc.data();
    return {
      id: tokenDoc.id,
      eventGuestId: tokenData.eventGuestId as string,
      guestId: tokenData.guestId as string | undefined,
      eventId: tokenData.eventId as string,
      token: tokenData.token as string,
      isUsed: Boolean(tokenData.isUsed),
      createdAt: parseFirestoreDate(tokenData.createdAt) ?? new Date(0),
      expiresAt: parseFirestoreDate(tokenData.expiresAt),
      usedAt: parseFirestoreDate(tokenData.usedAt),
    };
  }

  /**
   * Generuje unikalny token
   */
  private static generateUniqueToken(): string {
    return crypto.randomUUID();
  }

  /**
   * Wysyła zaproszenia e-mailem
   */
  static async sendEmailInvitations(
    invitations: GuestInvitation[],
    event: Event,
    delivery: InvitationDelivery
  ): Promise<InvitationSendResult> {
    return InvitationService.sendEmailInvitations(invitations, event, delivery);
  }

  /**
   * Generuje wiadomość SMS
   */
  static generateSMSMessage(invitation: GuestInvitation, event: Event): string {
    return tr('Cześć {{firstName}}! Zapraszamy na "{{title}}" {{date}}. Potwierdź obecność: {{rsvpUrl}}', { firstName: invitation.firstName, title: event.title, date: event.date.toLocaleDateString(getIntlLocale(), { timeZone: eventZone(event.timeZone) }), rsvpUrl: invitation.rsvpUrl });
  }

  /**
   * Śledzi analytics dla RSVP
   */
  private static async trackRSVPAnalytics(
    eventId: string,
    status: GuestStatus
  ): Promise<void> {
    // Implementacja śledzenia analytics
  }
}
