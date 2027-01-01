import { tr } from '../../i18n/tr';
// services/firebase/eventGuestService.ts
import {
  collection,
  doc,
  documentId,
  type QuerySnapshot,
  getDocs,
  getDoc,
  runTransaction,
  query,
  where,
  Timestamp,
  increment,
} from 'firebase/firestore';
import { httpsCallable } from './callable';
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
  aggregateRsvpCountsFromGuests,
  type EventRsvpCounts,
} from '../../utils/partyInvitationUtils';
import { eventCommand, refreshDashboard } from './eventCommand';
import {
  groupDiet,
  invitationDiet,
} from '../../../functions/src/invitationDiet';
import {
  checkSeparateLinks,
  conflictRevision,
  isLegacyCandidate,
  type LegacyRow,
  invitationDate,
  legacyLinks,
} from '../../../functions/src/legacyInvitations';
import {
  companionDetails,
  invitationMembers,
} from '../../../functions/src/primaryMember';
import { normalizePhone, standalonePhone } from '../../../functions/src/phone';

type GuestSelection = Pick<
  EventGuest,
  'id' | 'eventId' | 'partyVersion' | 'replyVersion'
>;

type LiveInvitationData = { guestCount: number; tokens: QuerySnapshot };

async function resolveGuestLinks<T extends LegacyRow>(
  rows: T[],
  live?: LiveInvitationData
) {
  const links = legacyLinks(rows);
  let revision: string | undefined;
  const eventId = rows[0]?.eventId;
  if (eventId && (links.linked.size || links.repeated.size)) {
    const [guestCount, tokens] = live
      ? ([live.guestCount, live.tokens] as const)
      : await Promise.all([
          getDoc(doc(db, COLLECTIONS.EVENTS, eventId)).then(
            event => event.data()?.guestCount
          ),
          getDocs(
            query(collection(db, 'rsvpTokens'), where('eventId', '==', eventId))
          ),
        ]);
    checkSeparateLinks(
      rows,
      links,
      guestCount,
      new Set(
        tokens.docs.map(
          token => token.get('eventGuestId') || token.get('guestId')
        )
      )
    );
    if (links.conflicts.size)
      revision = await conflictRevision(
        links.conflicts,
        links.conflictSeats,
        tokens.docs
      );
  }
  return { ...links, revision };
}

async function loadContacts(
  snapshot: QuerySnapshot,
  contactsMap: Map<string, Record<string, unknown>>,
  forDiet = false
) {
  const uid = auth.currentUser?.uid;
  const ids = [
    ...new Set(
      snapshot.docs
        .filter(
          row =>
            !forDiet ||
            (row.get('status') !== 'pending' &&
              row.get('status') !== 'declined' &&
              (getInvitedSeatCount(row.data()) === 2 ||
                row.get('rsvpDietaryRestrictions') == null))
        )
        .map(row => row.get('contactId'))
        .filter(
          (id): id is string =>
            typeof id === 'string' && !!id && !contactsMap.has(id)
        )
    ),
  ];
  // Up to four queries in flight. Security rules evaluate every returned contact
  // and reject larger pages, so keep each one at 10 distinct document IDs.
  const load = async () => {
    while (ids.length) {
      const batch = ids.splice(0, 10);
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
    Array.from({ length: Math.min(4, Math.ceil(ids.length / 10)) }, load)
  );
}

// Old tabs can still hold a selection that is now hidden by a legacy match.
export async function hiddenGuestSelection(row: LegacyRow, id: string) {
  if (row.legacyCompanionOf) return true;
  if (!row.eventId || row.ambiguousCompanion || !isLegacyCandidate(row))
    return false;
  const snapshot = await getDocs(
    query(
      collection(db, COLLECTIONS.GUESTS),
      where('eventId', '==', row.eventId)
    )
  );
  const rows = snapshot.docs.map(
    doc => ({ ...doc.data(), id: doc.id }) as LegacyRow
  );
  const selected = rows.find(item => item.id === id);
  const links = await resolveGuestLinks(rows);
  return (
    !selected || links.linked.has(selected) || links.conflicts.has(selected)
  );
}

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
    const invited = invitationDate(eventGuestData.invitedAt);
    const created = invitationDate(eventGuestData.createdAt);
    const invitedAt = invited ?? created ?? new Date(0);
    const pair = getInvitedSeatCount(eventGuestData) === 2;
    const members =
      pair || eventGuestData.partyMembers
        ? invitationMembers(
            eventGuestData,
            contactsMap.get(eventGuestData.contactId as string) ??
              eventGuestData
          )
        : undefined;
    const baseFields = {
      id: eventGuestDoc.id,
      partyVersion: Number(eventGuestData.partyVersion ?? 0),
      replyVersion: Number(eventGuestData.replyVersion ?? 0),
      manualEmail: eventGuestData.manualEmail as EventGuest['manualEmail'],
      smsStatus: eventGuestData.smsStatus as EventGuest['smsStatus'],
      lastInvitationSentAt: (
        eventGuestData.lastInvitationSentAt as Timestamp | undefined
      )?.toDate(),
      checkedInCount: Number(eventGuestData.checkedInCount ?? 0),
      eventId: eventGuestData.eventId as string,
      contactId: eventGuestData.contactId as string | undefined,
      status: eventGuestData.status as GuestStatus,
      invitedAt,
      respondedAt: (
        eventGuestData.respondedAt as Timestamp | undefined
      )?.toDate(),
      invitationKind: !pair
        ? ('individual' as const)
        : (eventGuestData.invitationKind as EventGuest['invitationKind']),
      invitedSeatCount: eventGuestData.invitedSeatCount as number | undefined,
      partyMembers: members,
      attendingMemberIds: eventGuestData.attendingMemberIds as
        | string[]
        | undefined,
      attendingCount: eventGuestData.attendingCount as number | undefined,
      plusOneType: !pair
        ? ('none' as const)
        : (eventGuestData.plusOneType as EventGuest['plusOneType']),
      plusOneDetails: members?.[1] ? companionDetails(members[1]) : undefined,
      rsvpToken: eventGuestData.rsvpToken as string | undefined,
      eventSpecificNotes: eventGuestData.eventSpecificNotes as
        | string
        | undefined,
      rsvpNotes: eventGuestData.rsvpNotes as string | undefined,
      createdAt: created ?? invitedAt,
      missingInvitationDate: !invited && !created,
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
                primary?.firstName || eventGuestData.firstName || tr('Gość'),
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
        createdAt: created ?? invitedAt,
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
        tr('Błąd podczas pobierania gości wydarzenia: ') + String(error)
      );
    }
  }

  static async fromGuestSnapshot(
    snapshot: QuerySnapshot,
    contactsMap = new Map<string, Record<string, unknown>>(),
    live?: LiveInvitationData
  ) {
    await loadContacts(snapshot, contactsMap);

    const rawGuests: (EventGuest & { contact: Contact })[] = [];

    const rows = snapshot.docs.map(
      doc => ({ ...doc.data(), id: doc.id }) as LegacyRow
    );
    const { linked, ambiguous, conflicts, conflictSeats, revision } =
      await resolveGuestLinks(rows, live);
    for (const [i, row] of rows.entries()) {
      if (row.legacyCompanionOf || linked.has(row)) continue;
      const mapped = this.mapGuestDocument(snapshot.docs[i], contactsMap);
      if (mapped) {
        if (ambiguous.has(row)) mapped.ambiguousCompanion = true;
        const mainId = conflicts.get(row)?.id;
        if (mainId)
          mapped.invitationConflict = {
            mainId,
            seats: conflictSeats,
            revision,
          };
        rawGuests.push(mapped);
      }
    }
    const eventGuests = rawGuests;

    eventGuests.sort((a, b) => b.invitedAt.getTime() - a.invitedAt.getTime());

    return eventGuests;
  }

  /**
   * Aktualizuje status gościa (po ID dokumentu w kolekcji guests).
   * Działa dla gości z contactId i legacy (mock / bez kontaktu).
   */
  static async updateGuestStatus(
    selection: GuestSelection,
    newStatus: GuestStatus
  ): Promise<void> {
    const {
      eventId,
      id: eventGuestId,
      partyVersion = 0,
      replyVersion = 0,
    } = selection;
    try {
      const eventGuestRef = doc(db, COLLECTIONS.GUESTS, eventGuestId);
      await runTransaction(db, async tx => {
        const eventGuestSnap = await tx.get(eventGuestRef);

        if (!eventGuestSnap.exists()) {
          throw new Error(tr('Gość nie został znaleziony'));
        }

        const eventGuestData = eventGuestSnap.data();
        if (await hiddenGuestSelection(eventGuestData, eventGuestId))
          throw new Error(tr('Wpis należy do zaproszenia pary. Odśwież listę.'));
        if (eventGuestData.eventId !== eventId) {
          throw new Error(tr('Gość nie należy do tego wydarzenia'));
        }

        if (
          (eventGuestData.partyVersion ?? 0) !== partyVersion ||
          (eventGuestData.replyVersion ?? 0) !== replyVersion
        ) {
          throw new Error(
            tr('Skład lub odpowiedź uległy zmianie. Odśwież listę i sprawdź dane.')
          );
        }
        const oldStatus = (eventGuestData.status as GuestStatus) || 'pending';
        if (oldStatus === newStatus) return;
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

        const members = invitationMembers(eventGuestData, eventGuestData);
        const selected = members.filter(m =>
          eventGuestData.attendingMemberIds?.includes(m.id)
        );
        const attendingMemberIds =
          newAttending === 0
            ? []
            : (selected.length === newAttending
                ? selected
                : newAttending === invitedSeatCount
                  ? members
                  : []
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
        tr('Błąd podczas aktualizacji statusu gościa: {{message}}', { message: error.message })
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
      throw new Error(tr('Sprawdź numer telefonu.'));
    const ref = doc(db, COLLECTIONS.GUESTS, guestId);
    await runTransaction(db, async tx => {
      const guest = (await tx.get(ref)).data();
      if (
        !guest ||
        guest.eventId !== eventId ||
        guest.contactId ||
        standalonePhone(guest) !== null
      )
        throw new Error(tr('Dane gościa zmieniły się. Odśwież listę.'));
      tx.update(ref, { phone, phoneNumber: phone, updatedAt: Timestamp.now() });
    });
    refreshDashboard();
  }

  /**
   * Usuwa gościa z wydarzenia
   */
  static async removeGuestById(selection: GuestSelection): Promise<void> {
    await eventCommand('removeGuest', {
      eventId: selection.eventId,
      guestId: selection.id,
      partyVersion: selection.partyVersion ?? 0,
      replyVersion: selection.replyVersion ?? 0,
    });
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
    const contacts = new Map<string, Record<string, unknown>>();
    const links = new Map<string, Map<string, Link>>();
    for (let i = 0; i < eventIds.length; i += 10) {
      const snapshot = await getDocs(
        query(
          collection(db, COLLECTIONS.GUESTS),
          where('eventId', 'in', eventIds.slice(i, i + 10)),
          ...(contactId ? [where('contactId', '==', contactId)] : [])
        )
      );
      await loadContacts(snapshot, contacts, true);
      for (const item of snapshot.docs) {
        const data = item.data();
        if (!data.contactId) continue;
        const source = contacts.get(data.contactId) ?? data;
        const seats = getInvitedSeatCount(data);
        const diet =
          seats === 2
            ? invitationDiet({
                ...data,
                partyMembers: invitationMembers(data, source),
                groupDietary: groupDiet(
                  data,
                  source.dietaryRestrictions as string | undefined
                ),
              })
            : invitationDiet({
                status: data.status,
                rsvpDietaryRestrictions:
                  data.rsvpDietaryRestrictions ?? source.dietaryRestrictions,
              });
        const ids = links.get(data.eventId) ?? new Map<string, Link>();
        ids.set(data.contactId, {
          status: data.status ?? 'pending',
          seats,
          respondedAt: data.respondedAt?.toDate(),
          sentAt: data.lastInvitationSentAt?.toDate(),
          reply: data.rsvpNotes,
          diet,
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
          ...data,
          id: guestDoc.id,
          invitedAt: invitationDate(data.invitedAt),
        } as EventGuest);
      });
    }

    for (const [eventId, rawGuests] of guestsByEvent) {
      const { linked, conflicts, conflictSeats } =
        await resolveGuestLinks(rawGuests);
      for (const [guest, main] of conflicts)
        if (main.id)
          guest.invitationConflict = { mainId: main.id, seats: conflictSeats };
      const guests = rawGuests.filter(
        guest => !guest.legacyCompanionOf && !linked.has(guest)
      );
      result.set(eventId, aggregateRsvpCountsFromGuests(guests));
    }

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
        tr('Błąd podczas pobierania wydarzeń kontaktu: {{message}}', { message: error.message })
      );
    }
  }
}
