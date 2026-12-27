// services/firebase/eventGuestService.ts
import {
  collection,
  doc,
  documentId,
  type QuerySnapshot,
  getDocs,
  runTransaction,
  query,
  where,
  Timestamp,
  increment,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions, auth } from '../../config/firebase';
import { db } from '../../config/firestore';
import {
  EventGuest,
  CreateEventGuestData,
  Contact,
  GuestStatus,
} from '../../types';
import { COLLECTIONS } from '../../types/firebase';
import {
  diffCountContributions,
  getAttendingCountFromGuest,
  getInvitedSeatCount,
  getStatusSeatContribution,
  resolvePartyMembers,
  isLegacyCompanionDocument,
  aggregateRsvpCountsFromGuests,
  type EventRsvpCounts,
} from '../../utils/partyInvitationUtils';
import { eventCommand, refreshDashboard } from './eventCommand';
import {
  groupDiet,
  invitationDiet,
} from '../../../functions/src/invitationDiet';
import { normalizePhone, standalonePhone } from '../../../functions/src/phone';

export class EventGuestService {
  /**
   * Dodaje kontakt do wydarzenia jako gościa (pojedynczo, para lub z towarzyszem).
   * Para/towarzysz = jedno zaproszenie, jeden dokument, 2 miejsca.
   */
  static async addContactToEvent(
    eventId: string,
    contactId: string,
    data: CreateEventGuestData,
    userId?: string
  ): Promise<EventGuest> {
    const command = httpsCallable<
      unknown,
      { id: string; time: number; guest: EventGuest }
    >(await getFirebaseFunctions(), 'contactCommand');
    const result = await command({
      action: 'invite',
      userId: userId ?? auth.currentUser?.uid ?? null,
      eventId,
      contactId,
      data: Object.fromEntries(
        Object.entries(data).filter(([, v]) => v !== undefined)
      ),
    });
    refreshDashboard();
    const { id, time, guest } = result.data;
    return {
      ...guest,
      id,
      createdAt: new Date(time),
      invitedAt: new Date(time),
    };
  }

  private static mapGuestDocument(
    eventGuestDoc: { id: string; data: () => Record<string, unknown> },
    contactsMap: Map<string, Record<string, unknown>>
  ): (EventGuest & { contact: Contact }) | null {
    const eventGuestData = eventGuestDoc.data();
    const invitedAt = (eventGuestData.invitedAt as Timestamp).toDate();
    const baseFields = {
      id: eventGuestDoc.id,
      partyVersion: Number(eventGuestData.partyVersion ?? 0),
      replyVersion: Number(eventGuestData.replyVersion ?? 0),
      manualEmail: eventGuestData.manualEmail as EventGuest['manualEmail'],
      checkedInCount: Number(eventGuestData.checkedInCount ?? 0),
      eventId: eventGuestData.eventId as string,
      contactId: eventGuestData.contactId as string | undefined,
      status: eventGuestData.status as GuestStatus,
      invitedAt,
      respondedAt: (
        eventGuestData.respondedAt as Timestamp | undefined
      )?.toDate(),
      invitationKind:
        eventGuestData.invitationKind as EventGuest['invitationKind'],
      invitedSeatCount: eventGuestData.invitedSeatCount as number | undefined,
      partyMembers: eventGuestData.partyMembers as EventGuest['partyMembers'],
      attendingMemberIds: eventGuestData.attendingMemberIds as
        | string[]
        | undefined,
      attendingCount: eventGuestData.attendingCount as number | undefined,
      plusOneType:
        (eventGuestData.plusOneType as EventGuest['plusOneType']) || 'none',
      plusOneDetails:
        eventGuestData.plusOneDetails as EventGuest['plusOneDetails'],
      rsvpToken: eventGuestData.rsvpToken as string | undefined,
      eventSpecificNotes: eventGuestData.eventSpecificNotes as
        | string
        | undefined,
      createdAt: (eventGuestData.createdAt as Timestamp).toDate(),
      updatedAt: (eventGuestData.updatedAt as Timestamp | undefined)?.toDate(),
    };

    if (eventGuestData.contactId) {
      const contactData = contactsMap.get(eventGuestData.contactId as string);
      if (!contactData) {
        const primary = baseFields.partyMembers?.[0];
        return this.mapGuestDocument(
          {
            id: eventGuestDoc.id,
            data: () => ({
              ...eventGuestData,
              contactId: undefined,
              firstName:
                primary?.firstName || eventGuestData.firstName || 'Gość',
              lastName: primary?.lastName || eventGuestData.lastName || '',
            }),
          },
          contactsMap
        );
      }

      return {
        ...baseFields,
        firstName: contactData.firstName as string,
        lastName: contactData.lastName as string,
        email: contactData.email as string,
        phone: contactData.phone as string | undefined,
        dietaryRestrictions:
          getInvitedSeatCount(baseFields) > 1
            ? groupDiet(
                eventGuestData,
                contactData.dietaryRestrictions as string | undefined
              )
            : ((eventGuestData.rsvpDietaryRestrictions ??
                contactData.dietaryRestrictions) as string | undefined),
        notes: eventGuestData.rsvpNotes as string | undefined,
        contact: {
          id: eventGuestData.contactId as string,
          userId: contactData.userId as string,
          email: contactData.email as string,
          firstName: contactData.firstName as string,
          lastName: contactData.lastName as string,
          phone: contactData.phone as string | undefined,
          dietaryRestrictions: contactData.dietaryRestrictions as
            | string
            | undefined,
          notes: contactData.notes as string | undefined,
          createdAt:
            (contactData.createdAt as Timestamp | undefined)?.toDate() ||
            new Date(),
          updatedAt: (contactData.updatedAt as Timestamp | undefined)?.toDate(),
          tags: contactData.tags as string[] | undefined,
        } as Contact,
      };
    }

    const phone = standalonePhone(eventGuestData);
    return {
      ...baseFields,
      phoneConflict: phone === null,
      firstName: (eventGuestData.firstName as string) || '',
      lastName: (eventGuestData.lastName as string) || '',
      email: (eventGuestData.email as string) || '',
      phone: phone ?? undefined,
      dietaryRestrictions:
        getInvitedSeatCount(baseFields) > 1
          ? groupDiet(
              eventGuestData,
              eventGuestData.dietaryRestrictions as string | undefined
            )
          : ((eventGuestData.rsvpDietaryRestrictions ??
              eventGuestData.dietaryRestrictions) as string | undefined),
      notes: (eventGuestData.rsvpNotes ?? eventGuestData.notes) as
        | string
        | undefined,
      contact: {
        id: `guest-${eventGuestDoc.id}`,
        userId: '',
        email: (eventGuestData.email as string) || '',
        firstName: (eventGuestData.firstName as string) || '',
        lastName: (eventGuestData.lastName as string) || '',
        phone: phone ?? undefined,
        dietaryRestrictions: eventGuestData.dietaryRestrictions as
          | string
          | undefined,
        notes: eventGuestData.notes as string | undefined,
        createdAt:
          (eventGuestData.createdAt as Timestamp | undefined)?.toDate() ||
          new Date(),
        updatedAt: (
          eventGuestData.updatedAt as Timestamp | undefined
        )?.toDate(),
        tags: [],
      } as Contact,
    };
  }

  /**
   * Pobiera gości wydarzenia z danymi kontaktów
   */
  static async getEventGuests(
    eventId: string
  ): Promise<(EventGuest & { contact: Contact })[]> {
    try {
      const eventGuestsQuery = query(
        collection(db, COLLECTIONS.GUESTS),
        where('eventId', '==', eventId)
      );

      const snapshot = await getDocs(eventGuestsQuery);

      return await this.fromGuestSnapshot(snapshot);
    } catch (error: unknown) {
      throw new Error(
        'Błąd podczas pobierania gości wydarzenia: ' + String(error)
      );
    }
  }

  static async fromGuestSnapshot(
    snapshot: QuerySnapshot,
    contactsMap = new Map<string, Record<string, unknown>>()
  ) {
    const uid = auth.currentUser?.uid;
    const ids = [
      ...new Set(
        snapshot.docs
          .map(row => row.get('contactId'))
          .filter(
            (id): id is string =>
              typeof id === 'string' && !!id && !contactsMap.has(id)
          )
      ),
    ];
    // Up to four queries in flight, each with at most 30 distinct document IDs.
    const load = async () => {
      while (ids.length) {
        const batch = ids.splice(0, 30);
        const contacts = await getDocs(
          query(
            collection(db, COLLECTIONS.CONTACTS),
            where('userId', '==', uid ?? ''),
            where(documentId(), 'in', batch)
          )
        );
        contacts.docs.forEach(row => contactsMap.set(row.id, row.data()));
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(4, Math.ceil(ids.length / 30)) }, load)
    );

    const rawGuests: (EventGuest & { contact: Contact })[] = [];

    for (const eventGuestDoc of snapshot.docs) {
      const mapped = this.mapGuestDocument(eventGuestDoc, contactsMap);
      if (mapped) rawGuests.push(mapped);
    }

    const eventGuests = rawGuests.filter(
      guest => !isLegacyCompanionDocument(guest, rawGuests)
    );

    eventGuests.sort((a, b) => b.invitedAt.getTime() - a.invitedAt.getTime());

    return eventGuests;
  }

  /**
   * Aktualizuje status gościa (po ID dokumentu w kolekcji guests).
   * Działa dla gości z contactId i legacy (mock / bez kontaktu).
   */
  static async updateGuestStatus(
    eventId: string,
    eventGuestId: string,
    newStatus: GuestStatus
  ): Promise<void> {
    try {
      const eventGuestRef = doc(db, COLLECTIONS.GUESTS, eventGuestId);
      await runTransaction(db, async tx => {
        const eventGuestSnap = await tx.get(eventGuestRef);

        if (!eventGuestSnap.exists()) {
          throw new Error('Gość nie został znaleziony');
        }

        const eventGuestData = eventGuestSnap.data();
        if (eventGuestData.eventId !== eventId) {
          throw new Error('Gość nie należy do tego wydarzenia');
        }

        const oldStatus = (eventGuestData.status as GuestStatus) || 'pending';
        const invitedSeatCount = getInvitedSeatCount(
          eventGuestData as EventGuest
        );
        const oldAttending = getAttendingCountFromGuest(
          eventGuestData as EventGuest
        );

        let newAttending = oldAttending;
        if (newStatus === 'declined' || newStatus === 'pending') {
          newAttending = 0;
        } else if (newStatus === 'accepted' || newStatus === 'maybe') {
          newAttending =
            oldAttending > 0
              ? oldAttending
              : invitedSeatCount > 1
                ? invitedSeatCount
                : 1;
        }

        const members = resolvePartyMembers(eventGuestData as EventGuest);
        const selected = members.filter(m =>
          eventGuestData.attendingMemberIds?.includes(m.id)
        );
        const attendingMemberIds =
          newAttending === 0
            ? []
            : (selected.length === newAttending
                ? selected
                : members.slice(0, newAttending)
              ).map(member => member.id);
        tx.update(eventGuestRef, {
          status: newStatus,
          replyVersion: increment(1),
          attendingMemberIds,
          attendingCount: newAttending,
          respondedAt: newStatus === 'pending' ? null : Timestamp.now(),
          updatedAt: Timestamp.now(),
        });

        const delta = diffCountContributions(
          getStatusSeatContribution({
            status: oldStatus,
            invitedSeatCount,
            attendingCount: oldAttending,
          }),
          getStatusSeatContribution({
            status: newStatus,
            invitedSeatCount,
            attendingCount: newAttending,
          })
        );
        if (Object.keys(delta).length)
          tx.update(
            doc(db, COLLECTIONS.EVENTS, eventId),
            Object.fromEntries(
              Object.entries(delta).map(([field, value]) => [
                field,
                increment(value),
              ])
            )
          );
      });
      refreshDashboard();
    } catch (error: any) {
      throw new Error(
        `Błąd podczas aktualizacji statusu gościa: ${error.message}`
      );
    }
  }

  static async confirmGuestPhone(
    eventId: string,
    guestId: string,
    value: string
  ) {
    const phone = value.trim();
    if (phone && !normalizePhone(phone))
      throw new Error('Sprawdź numer telefonu.');
    const ref = doc(db, COLLECTIONS.GUESTS, guestId);
    await runTransaction(db, async tx => {
      const guest = (await tx.get(ref)).data();
      if (
        !guest ||
        guest.eventId !== eventId ||
        guest.contactId ||
        standalonePhone(guest) !== null
      )
        throw new Error('Dane gościa zmieniły się. Odśwież listę.');
      tx.update(ref, { phone, phoneNumber: phone, updatedAt: Timestamp.now() });
    });
    refreshDashboard();
  }

  /**
   * Usuwa gościa z wydarzenia
   */
  static async removeGuestById(
    eventId: string,
    guestId: string
  ): Promise<void> {
    await eventCommand('removeGuest', { eventId, guestId });
  }

  /**
   * Aktualizuje skład zaproszenia (para / towarzysz) na jednym dokumencie.
   */
  static async updateGuestPlusOne(
    eventId: string,
    contactId: string,
    plusOneType: 'none' | 'withDetails',
    plusOneDetails?: {
      firstName?: string;
      lastName?: string;
      dietaryRestrictions?: string;
      dietaryConfirmed?: boolean;
    },
    invitationKind:
      | 'couple'
      | 'individual_with_companion' = 'individual_with_companion',
    version?: Pick<EventGuest, 'id' | 'partyVersion' | 'replyVersion'>
  ): Promise<void> {
    await eventCommand('changeParty', {
      ...(version && { guestId: version.id }),
      partyVersion: version?.partyVersion ?? 0,
      replyVersion: version?.replyVersion ?? 0,
      eventId,
      contactId,
      kind: plusOneType === 'none' ? 'individual' : invitationKind,
      partner: plusOneDetails ?? null,
    });
  }

  /**
   * Grupuje unikalne kontakty według wydarzenia.
   */
  static async getDirectoryLinks(eventIds: string[], contactId?: string) {
    type Link = {
      status: GuestStatus;
      seats: number;
      respondedAt?: Date;
      sentAt?: Date;
      reply?: string;
      diet?: string;
      eventNotes?: string;
    };
    const links = new Map<string, Map<string, Link>>();
    for (let i = 0; i < eventIds.length; i += 10) {
      const snapshot = await getDocs(
        query(
          collection(db, COLLECTIONS.GUESTS),
          where('eventId', 'in', eventIds.slice(i, i + 10)),
          ...(contactId ? [where('contactId', '==', contactId)] : [])
        )
      );
      for (const item of snapshot.docs) {
        const data = item.data();
        if (!data.contactId) continue;
        const ids = links.get(data.eventId) ?? new Map<string, Link>();
        ids.set(data.contactId, {
          status: data.status ?? 'pending',
          seats: data.invitedSeatCount ?? 1,
          respondedAt: data.respondedAt?.toDate(),
          sentAt: data.lastInvitationSentAt?.toDate(),
          reply: data.rsvpNotes,
          diet: invitationDiet(data),
          eventNotes: data.eventSpecificNotes,
        });
        links.set(data.eventId, ids);
      }
    }
    return links;
  }

  static async getContactEventCounts(
    contactIds: string[]
  ): Promise<Map<string, number>> {
    if (!contactIds.length) return new Map();

    const eventCountMap = new Map<string, number>();

    // Firestore 'in' obsługuje max 30 wartości – dzielemy na partie po 10
    const batchSize = 10;
    const batches: string[][] = [];
    for (let i = 0; i < contactIds.length; i += batchSize) {
      batches.push(contactIds.slice(i, i + batchSize));
    }

    await Promise.all(
      batches.map(async batch => {
        const q = query(
          collection(db, COLLECTIONS.GUESTS),
          where('userId', '==', auth.currentUser?.uid ?? ''),
          where('contactId', 'in', batch)
        );
        const snapshot = await getDocs(q);
        snapshot.docs.forEach(d => {
          const cid = d.data().contactId;
          if (cid) {
            eventCountMap.set(cid, (eventCountMap.get(cid) || 0) + 1);
          }
        });
      })
    );

    return eventCountMap;
  }

  /**
   * Liczy RSVP per wydarzenie na podstawie dokumentów gości (pomija legacy towarzyszy).
   */
  static async getRsvpCountsForEvents(
    eventIds: string[]
  ): Promise<Map<string, EventRsvpCounts>> {
    const result = new Map<string, EventRsvpCounts>();
    if (!eventIds.length) return result;

    const guestsByEvent = new Map<string, Partial<EventGuest>[]>();
    eventIds.forEach(eventId => {
      guestsByEvent.set(eventId, []);
      result.set(eventId, {
        guestCount: 0,
        acceptedCount: 0,
        pendingCount: 0,
        declinedCount: 0,
        maybeCount: 0,
      });
    });

    const batchSize = 10;
    for (let i = 0; i < eventIds.length; i += batchSize) {
      const batch = eventIds.slice(i, i + batchSize);
      const guestsQuery = query(
        collection(db, COLLECTIONS.GUESTS),
        where('eventId', 'in', batch)
      );
      const snapshot = await getDocs(guestsQuery);

      snapshot.docs.forEach(guestDoc => {
        const data = guestDoc.data();
        const eventId = data.eventId as string;
        if (!guestsByEvent.has(eventId)) return;
        guestsByEvent.get(eventId)!.push({
          id: guestDoc.id,
          ...data,
          invitedAt: (data.invitedAt as Timestamp | undefined)?.toDate(),
        } as EventGuest);
      });
    }

    guestsByEvent.forEach((rawGuests, eventId) => {
      const guests = rawGuests.filter(
        guest => !isLegacyCompanionDocument(guest, rawGuests)
      );
      result.set(eventId, aggregateRsvpCountsFromGuests(guests));
    });

    return result;
  }

  /**
   * Pobiera wydarzenia, w których uczestniczy kontakt
   */
  static async getContactEvents(contactId: string): Promise<string[]> {
    try {
      const eventGuestsQuery = query(
        collection(db, COLLECTIONS.GUESTS),
        where('userId', '==', auth.currentUser?.uid ?? ''),
        where('contactId', '==', contactId)
      );

      const snapshot = await getDocs(eventGuestsQuery);
      return snapshot.docs.map(doc => doc.data().eventId);
    } catch (error: any) {
      throw new Error(
        `Błąd podczas pobierania wydarzeń kontaktu: ${error.message}`
      );
    }
  }
}
