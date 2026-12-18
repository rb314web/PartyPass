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
import { httpsCallable } from 'firebase/functions';
import { resolveRsvpDeadlineFromDates } from '../../utils/rsvpEventHelpers';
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

import QRCode from 'qrcode';

export class NewRSVPService {
  private static readonly RSVP_TOKENS_COLLECTION = 'rsvpTokens';
  private static readonly BASE_URL =
    process.env.REACT_APP_BASE_URL ||
    globalThis.location?.origin ||
    'http://localhost:3000';

  /**
   * Generuje unikalny token RSVP dla EventGuest
   */
  static async generateRSVPToken(
    eventGuestId: string,
    eventId: string
  ): Promise<RSVPToken> {
    try {
      const token = this.generateUniqueToken();
      const now = new Date();

      // Termin odpowiedzi: 1) rsvpDeadline ustawiony przez organizatora,
      // 2) inaczej godzina rozpoczęcia wydarzenia. Fallback: 30 dni od teraz.
      let expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      try {
        const eventSnap = await getDoc(doc(db, COLLECTIONS.EVENTS, eventId));
        if (eventSnap.exists()) {
          const data = eventSnap.data();
          const deadline = parseFirestoreDate(data?.rsvpDeadline);
          const eventDate = parseFirestoreDate(data?.date);
          if (eventDate) {
            expiresAt = resolveRsvpDeadlineFromDates(deadline, eventDate);
          }
        }
      } catch {
        // zachowaj fallback
      }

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
      throw new Error(`Błąd podczas generowania tokenu RSVP: ${error.message}`);
    }
  }

  /**
   * Pobiera token RSVP po tokenie
   */
  private static async readInvitation(token: string) {
    type Preview = {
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
    if (!data) return null;
    const rsvpToken: RSVPToken = {
      ...data.meta,
      createdAt: new Date(data.meta.createdAt),
      expiresAt: data.meta.expiresAt
        ? new Date(data.meta.expiresAt)
        : undefined,
    };
    return { rsvpToken, guest: data.guest };
  }

  static async getRSVPToken(token: string): Promise<RSVPToken | null> {
    return (await this.readInvitation(token))?.rsvpToken ?? null;
  }

  /**
   * Zwraca aktualny termin RSVP dla wydarzenia (autorytatywny, „na żywo").
   * Priorytet: rsvpDeadline ustawiony przez organizatora, inaczej godzina rozpoczęcia wydarzenia.
   * Dzięki temu zmiana terminu przez organizatora działa również dla już wygenerowanych linków.
   */
  private static async getEventDeadline(eventId: string): Promise<Date | null> {
    try {
      const snap = await getDoc(doc(db, COLLECTIONS.EVENTS, eventId));
      if (!snap.exists()) return null;
      const data = snap.data();
      const deadline = parseFirestoreDate(data?.rsvpDeadline);
      const eventDate = parseFirestoreDate(data?.date);
      if (eventDate) {
        return resolveRsvpDeadlineFromDates(deadline, eventDate);
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Waliduje token RSVP
   */
  static async validateRSVPToken(
    token: string
  ): Promise<{ valid: boolean; reason?: string }> {
    try {
      const rsvpToken = await this.getRSVPToken(token);

      if (!rsvpToken) {
        return { valid: false, reason: 'Token nie istnieje' };
      }

      // Autorytatywny termin pochodzi z wydarzenia (uwzględnia zmiany organizatora).
      // Gdy nie uda się go ustalić, opieramy się na terminie zapisanym w tokenie.
      const deadline = await this.getEventDeadline(rsvpToken.eventId);
      const deadlinePassed = deadline
        ? deadline.getTime() < Date.now()
        : !isRSVPTokenActive(rsvpToken);

      if (deadlinePassed) {
        return {
          valid: false,
          reason: 'Termin na przesłanie odpowiedzi minął',
        };
      }

      return { valid: true };
    } catch (error) {
      return { valid: false, reason: 'Błąd podczas walidacji tokenu' };
    }
  }

  /**
   * Pobiera dane gościa i wydarzenia na podstawie tokenu
   */
  static async getRSVPData(token: string): Promise<{
    eventGuest: (EventGuest & { contact: Contact }) | null;
    event: Event;
    rsvpToken: RSVPToken;
  } | null> {
    try {
      const preview = await this.readInvitation(token);
      if (!preview) return null;
      const { rsvpToken, guest } = preview;
      // Pobierz dane Event
      const eventRef = doc(db, COLLECTIONS.EVENTS, rsvpToken.eventId);
      const eventDoc = await getDoc(eventRef);

      if (!eventDoc.exists()) {
        throw new Error('Wydarzenie nie istnieje');
      }

      const eventData = eventDoc.data();

      const event: Event = {
        id: eventDoc.id,
        userId: eventData.userId,
        title: eventData.title,
        description: eventData.description || '',
        date: eventData.date.toDate(),
        rsvpDeadline: eventData.rsvpDeadline
          ? eventData.rsvpDeadline.toDate()
          : undefined,
        location: eventData.location,
        latitude: eventData.latitude,
        longitude: eventData.longitude,
        maxGuests: eventData.maxGuests || 0,
        guestCount: eventData.guestCount || 0,
        acceptedCount: eventData.acceptedCount || 0,
        declinedCount: eventData.declinedCount || 0,
        pendingCount: eventData.pendingCount || 0,
        maybeCount: eventData.maybeCount || 0,
        status: eventData.status,
        dresscode: eventData.dresscode || '',
        additionalInfo: eventData.additionalInfo || '',
        organizerEmail: eventData.organizerEmail || '',
        organizerPhone: eventData.organizerPhone || '',
        allowPlusOne: Boolean(eventData.allowPlusOne),
        createdAt: eventData.createdAt.toDate(),
        updatedAt: eventData.updatedAt?.toDate(),
      };

      if (!guest) return { eventGuest: null, event, rsvpToken };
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
        respondedAt: guest.respondedAt
          ? new Date(guest.respondedAt)
          : undefined,
        updatedAt: guest.updatedAt ? new Date(guest.updatedAt) : undefined,
        rsvpToken: token,
      };
      return {
        eventGuest: eventGuest as EventGuest & { contact: Contact },
        event,
        rsvpToken,
      };
    } catch (error: any) {
      throw new Error(`Błąd podczas pobierania danych RSVP: ${error.message}`);
    }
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
        : `Błąd podczas przetwarzania odpowiedzi RSVP: ${message}`;
    }

    const friendly: Record<string, string> = {
      'invalid-argument': 'Nieprawidłowe dane odpowiedzi RSVP',
      'not-found': 'Link RSVP jest nieprawidłowy lub wygasł',
      'failed-precondition': 'Termin na przesłanie odpowiedzi minął',
      'permission-denied': 'Brak uprawnień do zapisu odpowiedzi',
      internal:
        'Serwer RSVP jest chwilowo niedostępny. Spróbuj ponownie za chwilę.',
      unavailable: 'Serwer RSVP jest chwilowo niedostępny',
    };

    return (
      friendly[code] ||
      'Nie udało się zapisać odpowiedzi RSVP. Spróbuj ponownie.'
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
      const qrCodeDataUrl = await QRCode.toDataURL(url, {
        width: 300,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      });
      return qrCodeDataUrl;
    } catch (error: any) {
      throw new Error('Nie udało się wygenerować kodu QR');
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
      let rsvpToken = await this.getActiveRSVPTokenForEventGuest(
        eventGuestId,
        eventId
      );

      if (!rsvpToken) {
        rsvpToken = await this.generateRSVPToken(eventGuestId, eventId);
      }

      const rsvpUrl = this.generateRSVPUrl(rsvpToken.token);
      const qrCode = await this.generateQRCode(rsvpToken.token);

      return {
        rsvpUrl,
        qrCode,
        token: rsvpToken.token,
      };
    } catch (error: any) {
      throw new Error(`Błąd podczas generowania linku RSVP: ${error.message}`);
    }
  }

  /**
   * Tworzy zaproszenia dla wszystkich gości wydarzenia
   */
  static async generateInvitationsForEvent(
    eventId: string
  ): Promise<GuestInvitation[]> {
    try {
      // Pobierz wszystkich gości wydarzenia przez EventGuestService
      const eventGuests = await EventGuestService.getEventGuests(eventId);
      const invitations: GuestInvitation[] = [];

      for (const eventGuest of eventGuests) {
        let rsvpToken = await this.getActiveRSVPTokenForEventGuest(
          eventGuest.id,
          eventId
        );

        if (!rsvpToken) {
          rsvpToken = await this.generateRSVPToken(eventGuest.id, eventId);
        }

        const rsvpUrl = this.generateRSVPUrl(rsvpToken.token);
        const qrCode = await this.generateQRCode(rsvpToken.token);

        invitations.push({
          eventGuestId: eventGuest.id,
          contactId: eventGuest.contactId,
          email: eventGuest.contact?.email ?? eventGuest.email ?? '',
          phone: eventGuest.contact?.phone ?? eventGuest.phone,
          firstName: eventGuest.contact?.firstName ?? eventGuest.firstName,
          lastName: eventGuest.contact?.lastName ?? eventGuest.lastName,
          status: eventGuest.status,
          rsvpToken: rsvpToken.token,
          rsvpUrl,
          qrCode,
        });
      }

      return invitations;
    } catch (error: any) {
      throw new Error(`Błąd podczas generowania zaproszeń: ${error.message}`);
    }
  }

  /**
   * Najnowszy aktywny token RSVP dla gościa (nie wygasły, nie użyte)
   */
  private static async getActiveRSVPTokenForEventGuest(
    eventGuestId: string,
    eventId: string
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
      return tokens.find(isRSVPTokenActive) ?? null;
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
    return `Cześć ${invitation.firstName}! Zapraszamy na "${event.title}" ${event.date.toLocaleDateString('pl-PL')}. Potwierdź obecność: ${invitation.rsvpUrl}`;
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
