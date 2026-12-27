import { effectivePlan } from './effectivePlan';
import { eventZone } from './delivery';
import { standalonePhone } from './phone';
import * as admin from 'firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import * as functions from 'firebase-functions';
import { randomUUID } from 'crypto';
import {
  accountUsage,
  planLimitsFor,
  checkSeats,
  guestSnapshot,
} from './contacts';
import {
  invitationDelta,
  getInvitedSeatCountFromData,
  getAttendingCountFromData,
} from './invitationCounts';

const { HttpsError } = functions.https;
type Data = FirebaseFirestore.DocumentData;
type Transaction = FirebaseFirestore.Transaction;
const invalid = (message: string): never => {
  throw new HttpsError('invalid-argument', message);
};

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !value || value.includes('/'))
    return invalid('Nieprawidłowy identyfikator.');
  return value;
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function timestamp(ms: number) {
  if (!Number.isSafeInteger(ms) || !Number.isFinite(new Date(ms).getTime()))
    return invalid('Nieprawidłowy termin.');
  return Timestamp.fromMillis(ms);
}

async function ownedEvent(tx: Transaction, uid: string, id: string) {
  const ref = admin.firestore().collection('events').doc(identifier(id));
  const event = (await tx.get(ref)).data();
  if (!event || event.userId !== uid)
    throw new HttpsError('permission-denied', 'Brak dostępu do wydarzenia.');
  return { ref, event };
}

function copyInvitation(
  source: Data,
  eventId: string,
  userId: string,
  now: Timestamp
) {
  const seats = getInvitedSeatCountFromData(source);
  const primary = source.partyMembers?.[0] ?? source;
  const partner = source.partyMembers?.[1] ?? source.plusOneDetails ?? {};
  const couple =
    source.invitationKind === 'couple' || partner.role === 'partner';
  const member = (data: Data, role: string) => ({
    id: randomUUID(),
    role,
    firstName: text(data.firstName),
    lastName: text(data.lastName),
    dietaryRestrictions: text(data.dietaryRestrictions),
  });
  const partyMembers = [member(primary, 'primary')];
  if (seats === 2)
    partyMembers.push(member(partner, couple ? 'partner' : 'companion'));
  return {
    userId,
    eventId,
    ...(source.contactId
      ? { contactId: source.contactId }
      : guestSnapshot({
          ...source,
          phone: standalonePhone(source) ?? '',
        })),
    invitationKind:
      seats === 1
        ? 'individual'
        : couple
          ? 'couple'
          : 'individual_with_companion',
    partyMembers,
    invitedSeatCount: seats,
    attendingMemberIds: [],
    attendingCount: 0,
    plusOne: seats === 2,
    plusOneType: seats === 2 ? 'withDetails' : 'none',
    ...(seats === 2
      ? {
          plusOneDetails: {
            firstName: text(partner.firstName),
            lastName: text(partner.lastName),
            dietaryRestrictions: text(partner.dietaryRestrictions),
          },
        }
      : {}),
    status: 'pending',
    createdAt: now,
    invitedAt: now,
  };
}

async function createEvent(
  tx: Transaction,
  uid: string,
  input: Data,
  profile: Data
) {
  const db = admin.firestore();
  const quota = planLimitsFor(effectivePlan(profile));
  const usage = Number.isFinite(quota.events)
    ? await accountUsage(tx, uid)
    : { events: 0, guests: 0 };
  if (usage.events >= quota.events)
    throw new HttpsError(
      'resource-exhausted',
      'Osiągnięto limit wydarzeń w planie.'
    );
  const original =
    input.action === 'duplicate'
      ? await ownedEvent(tx, uid, input.eventId)
      : null;
  const data = original?.event ?? input;
  const date = timestamp(input.date);
  const title = text(input.title);
  if (
    !title ||
    !text(data.location) ||
    !Number.isSafeInteger(data.maxGuests) ||
    data.maxGuests <= 0
  )
    return invalid('Podaj tytuł, lokalizację i prawidłowy limit miejsc.');
  const ref = db.collection('events').doc();
  const now = Timestamp.now();
  const copies = [];
  let seats = 0;
  if (original && input.includeGuests === true) {
    const guests = await tx.get(
      db.collection('guests').where('eventId', '==', original.ref.id)
    );
    const contacts = guests.docs.filter(d => d.get('contactId'));
    for (const guest of guests.docs) {
      const row = guest.data();
      // W starszym modelu osoba towarzysząca mogła mieć osobny dokument.
      if (
        !row.contactId &&
        !row.partyMembers?.length &&
        !row.invitedSeatCount &&
        !text(row.email) &&
        !text(row.phone) &&
        !text(row.phoneNumber) &&
        contacts.some(d => {
          const main = d.data();
          const partner = main.partyMembers?.[1] ?? main.plusOneDetails;
          return (
            partner &&
            getInvitedSeatCountFromData(main) === 2 &&
            text(row.firstName) === text(partner.firstName) &&
            text(row.lastName) === text(partner.lastName) &&
            Math.abs(main.invitedAt?.toMillis() - row.invitedAt?.toMillis()) <
              5000
          );
        })
      )
        continue;
      const copy = copyInvitation(row, ref.id, uid, now);
      copies.push(copy);
      seats += copy.invitedSeatCount;
    }
  }
  if (seats > data.maxGuests || usage.guests + seats > quota.guests)
    throw new HttpsError(
      'resource-exhausted',
      'Brak miejsc w wydarzeniu lub w planie.'
    );
  // Termin RSVP oryginału nie obowiązuje w nowym wydarzeniu.
  const deadline =
    !original && input.rsvpDeadline != null
      ? timestamp(input.rsvpDeadline)
      : null;
  if (deadline && deadline.toMillis() > date.toMillis())
    return invalid('Termin RSVP jest po wydarzeniu.');
  // Copies and older documents require an explicit new opt-in.
  const days =
    !original && Array.isArray(input.reminderDays)
      ? [7, 1].filter(day => input.reminderDays.includes(day))
      : [];
  tx.create(ref, {
    userId: uid,
    title,
    date,
    createdAt: now,
    updatedAt: now,
    timeZone: eventZone(data.timeZone),
    status: 'active',
    description: text(data.description),
    location: text(data.location),
    maxGuests: data.maxGuests,
    ...(deadline ? { rsvpDeadline: deadline } : {}),
    ...(Number.isFinite(data.latitude) && Number.isFinite(data.longitude)
      ? { latitude: data.latitude, longitude: data.longitude }
      : {}),
    category: text(data.category) || 'other',
    tags: Array.isArray(data.tags)
      ? data.tags.filter((tag: unknown) => typeof tag === 'string')
      : [],
    isPublic: false,
    allowPlusOne: data.allowPlusOne === true,
    requireRSVP: data.requireRSVP !== false,
    settings: {
      allowGuestInvites: data.settings?.allowGuestInvites === true,
      requireApproval: data.settings?.requireApproval === true,
      sendReminders: days.length > 0,
      automaticEmail: days.length > 0,
      reminderDays: days,
    },
    guestCount: seats,
    pendingCount: seats,
    acceptedCount: 0,
    declinedCount: 0,
    maybeCount: 0,
    dresscode: text(data.dresscode),
    additionalInfo: text(data.additionalInfo),
    ...(text(data.coverPattern)
      ? { coverPattern: text(data.coverPattern) }
      : {}),
    ...(!original && text(input.imageUrl)
      ? { imageUrl: text(input.imageUrl) }
      : {}),
    organizerEmail: text(profile.email),
    organizerPhone: text(profile.phoneNumber),
  });
  for (const copy of copies) tx.create(db.collection('guests').doc(), copy);
  if (original) {
    tx.create(db.collection('activities').doc(), {
      userId: uid,
      eventId: ref.id,
      type: 'event_duplicated',
      timestamp: now,
      message: 'Utworzono kopię wydarzenia „' + original.event.title + '”',
      metadata: {
        originalEventId: original.ref.id,
        newEventTitle: title,
        guestsCopied: seats,
      },
    });
  }
  return { id: ref.id, seats };
}

async function deleteEvent(tx: Transaction, uid: string, id: string) {
  const db = admin.firestore();
  const { ref, event } = await ownedEvent(tx, uid, id);
  const groups = await Promise.all(
    ['guests', 'rsvpTokens', 'activities', 'notifications'].map(name => {
      const related = db.collection(name).where('eventId', '==', id);
      return tx.get(
        name === 'activities' || name === 'notifications'
          ? related.where('userId', '==', uid)
          : related
      );
    })
  );
  for (const group of groups) for (const doc of group.docs) tx.delete(doc.ref);
  tx.create(db.collection('activities').doc(), {
    type: 'event_deleted',
    userId: uid,
    eventId: id,
    message: 'Usunięto wydarzenie „' + event.title + '”',
    timestamp: Timestamp.now(),
    metadata: {
      eventTitle: event.title,
      guestCount: event.guestCount,
      eventDate: event.date,
    },
  });
  tx.delete(ref);
  return { id };
}

// Aktualizacja zaproszenia i liczników jest jedną operacją, również przy zmianie +1.
async function changeGuest(
  tx: Transaction,
  uid: string,
  input: Data,
  profile: Data
) {
  const db = admin.firestore();
  const { ref, event } = await ownedEvent(tx, uid, input.eventId);
  const guests = db.collection('guests');
  const now = Timestamp.now();
  const quota = planLimitsFor(effectivePlan(profile));
  if (input.action === 'addGuest') {
    const data = input.guest;
    if (!data || !text(data.firstName)) return invalid('Podaj imię gościa.');
    const usage = await accountUsage(tx, uid);
    const kind = data.plusOne ? 'individual_with_companion' : 'individual';
    const seats = checkSeats(event, kind, usage.guests, quota.guests);
    const guest = guests.doc();
    const snapshot = copyInvitation(
      {
        ...guestSnapshot(data),
        invitedSeatCount: seats,
        plusOneDetails: data.plusOneDetails,
      },
      ref.id,
      uid,
      now
    );
    tx.create(guest, {
      ...snapshot,
      notes: text(data.notes),
      phoneNumber: text(data.phone),
    });
    tx.update(ref, {
      guestCount: (event.guestCount || 0) + seats,
      pendingCount: (event.pendingCount || 0) + seats,
    });
    return { id: guest.id };
  }
  const doc = input.guestId
    ? await tx.get(guests.doc(identifier(input.guestId)))
    : (
        await tx.get(
          guests
            .where('eventId', '==', ref.id)
            .where('contactId', '==', identifier(input.contactId))
            .limit(1)
        )
      ).docs[0];
  const guest = doc?.data();
  if (!guest || guest.eventId !== ref.id)
    throw new HttpsError('not-found', 'Nie znaleziono gościa wydarzenia.');
  const before = {
    status: guest.status || 'pending',
    invitedSeatCount: getInvitedSeatCountFromData(guest),
    attendingCount: getAttendingCountFromData(guest),
  };
  if (input.action === 'removeGuest') {
    const tokens = await tx.get(
      db.collection('rsvpTokens').where('eventId', '==', ref.id)
    );
    for (const t of tokens.docs)
      if ((t.get('eventGuestId') || t.get('guestId')) === doc.id)
        tx.delete(t.ref);
    tx.delete(doc.ref);
    tx.update(
      ref,
      updates(
        event,
        invitationDelta(before, {
          status: 'pending',
          invitedSeatCount: 0,
          attendingCount: 0,
        })
      )
    );
  } else {
    if (
      (input.partyVersion ?? 0) !== (guest.partyVersion ?? 0) ||
      (input.replyVersion ?? 0) !== (guest.replyVersion ?? 0)
    ) {
      throw new HttpsError(
        'aborted',
        'Zaproszenie lub odpowiedź zmieniły się. Otwórz ponownie edytor i sprawdź dane.'
      );
    }
    const kind = input.kind;
    if (!['individual', 'couple', 'individual_with_companion'].includes(kind))
      return invalid('Nieznany typ zaproszenia.');
    const seats = kind === 'individual' ? 1 : 2;
    if (seats > before.invitedSeatCount) {
      const usage = await accountUsage(tx, uid);
      checkSeats(
        { ...event, guestCount: event.guestCount - before.invitedSeatCount },
        kind,
        usage.guests - before.invitedSeatCount,
        quota.guests
      );
    } else if (
      kind === 'individual_with_companion' &&
      guest.invitationKind !== kind &&
      !event.allowPlusOne
    ) {
      throw new HttpsError(
        'failed-precondition',
        'Wydarzenie nie przewiduje osób towarzyszących.'
      );
    }
    const contact = guest.contactId
      ? (await tx.get(db.collection('contacts').doc(guest.contactId))).data()
      : null;
    const person = contact?.userId === uid ? contact : guest;
    const primary = guest.partyMembers?.[0] || {
      id: 'primary',
      role: 'primary',
      firstName: text(person.firstName),
      lastName: text(person.lastName),
    };
    const partner = {
      firstName: text(input.partner?.firstName),
      lastName: text(input.partner?.lastName),
      dietaryRestrictions: text(input.partner?.dietaryRestrictions),
    };
    const previousPartner = guest.partyMembers?.[1] ?? guest.plusOneDetails;
    const replaced =
      seats === 2 &&
      before.invitedSeatCount === 2 &&
      (text(previousPartner?.firstName) !== partner.firstName ||
        text(previousPartner?.lastName) !== partner.lastName);
    const removed = seats < before.invitedSeatCount;
    // The arrival counter cannot tell which member has already entered.
    if ((removed || replaced) && (guest.checkedInCount ?? 0) > 0) {
      throw new HttpsError(
        'failed-precondition',
        'W panelu wejścia wybierz „Cofnij”. Po zmianie składu ponownie zaznacz obecne osoby.'
      );
    }
    const currentKind =
      guest.invitationKind ??
      (before.invitedSeatCount === 1
        ? 'individual'
        : previousPartner?.role === 'partner'
          ? 'couple'
          : 'individual_with_companion');
    if (
      kind === currentKind &&
      seats === before.invitedSeatCount &&
      !replaced &&
      (seats === 1 ||
        text(previousPartner?.dietaryRestrictions) ===
          partner.dietaryRestrictions)
    )
      return { id: doc.id };
    // An editor may still send the old person's prefilled dietary text.
    if (
      replaced &&
      input.partner?.dietaryConfirmed !== true &&
      text(previousPartner?.dietaryRestrictions) === partner.dietaryRestrictions
    )
      partner.dietaryRestrictions = '';
    const expanded = seats > before.invitedSeatCount;
    // A single RSVP stores the current diet outside partyMembers.
    // An explicit empty string clears an inherited contact preference.
    if (expanded) {
      primary.dietaryRestrictions =
        guest.rsvpDietaryRestrictions ?? person.dietaryRestrictions ?? '';
    }
    const members = [primary];
    if (seats === 2)
      members.push({
        ...partner,
        id: replaced
          ? randomUUID()
          : guest.partyMembers?.[1]?.id ||
            (before.invitedSeatCount === 2 ? 'companion' : randomUUID()),
        role: kind === 'couple' ? 'partner' : 'companion',
      });
    const selectedIds: string[] = guest.attendingMemberIds ?? [];
    const primaryAttending = selectedIds.length
      ? selectedIds.includes(primary.id)
      : before.attendingCount === before.invitedSeatCount;
    // Never transfer the removed person's RSVP to the remaining guest.
    const reset =
      replaced ||
      expanded ||
      (removed && before.attendingCount > 0 && !primaryAttending);
    const status = reset ? 'pending' : before.status;
    const attendingMemberIds =
      status === 'pending' || status === 'declined'
        ? []
        : members
            .filter(member =>
              selectedIds.length
                ? selectedIds.includes(member.id)
                : before.attendingCount === before.invitedSeatCount
            )
            .map(member => member.id);
    const attendingCount = attendingMemberIds.length;
    const nextStatus =
      !attendingCount && (status === 'accepted' || status === 'maybe')
        ? 'pending'
        : status;
    tx.update(doc.ref, {
      invitationKind: kind,
      invitedSeatCount: seats,
      partyMembers: members,
      // Free text may identify the previous partner. Never prefill it for a new party.
      ...((replaced || removed) && { rsvpNotes: FieldValue.delete() }),
      ...((expanded || replaced) && {
        groupDietary: '',
        rsvpDietaryRestrictions: FieldValue.delete(),
      }),
      ...(removed && {
        groupDietary: FieldValue.delete(),
        rsvpDietaryRestrictions:
          primary.dietaryRestrictions ?? person.dietaryRestrictions ?? '',
      }),
      plusOneType: seats === 2 ? 'withDetails' : 'none',
      plusOne: seats === 2,
      plusOneDetails: seats === 2 ? partner : null,
      status: nextStatus,
      attendingCount,
      attendingMemberIds,
      partyVersion: FieldValue.increment(1),
      ...(nextStatus === 'pending' ? { respondedAt: FieldValue.delete() } : {}),
      updatedAt: now,
    });
    tx.update(
      ref,
      updates(
        event,
        invitationDelta(before, {
          status: nextStatus,
          invitedSeatCount: seats,
          attendingCount,
        })
      )
    );
  }
  return { id: doc.id };
}

function updates(event: Data, delta: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(delta).map(([field, value]) => [
      field,
      Math.max(0, (event[field] || 0) + value),
    ])
  );
}

export const eventCommand = functions.https.onCall(async (input, context) => {
  const uid = context.auth?.uid;
  if (!uid || (input?.userId && input.userId !== uid))
    throw new HttpsError('permission-denied', 'Brak dostępu.');
  const db = admin.firestore();
  return db.runTransaction(async tx => {
    // Wspólna blokada z contactCommand obejmuje również pierwszy zapis na koncie.
    const lock = db.collection('contactWrites').doc(uid);
    await tx.get(lock);
    const profile = (await tx.get(db.collection('users').doc(uid))).data();
    if (!profile) throw new HttpsError('failed-precondition', 'Brak profilu.');
    let result;
    switch (input?.action) {
      case 'create':
      case 'duplicate':
        result = await createEvent(tx, uid, input, profile);
        break;
      case 'delete':
        result = await deleteEvent(tx, uid, input.eventId);
        break;
      case 'removeGuest':
      case 'addGuest':
      case 'changeParty':
        result = await changeGuest(tx, uid, input, profile);
        break;
      default:
        return invalid('Nieznana operacja.');
    }
    tx.set(lock, { updatedAt: Timestamp.now() }, { merge: true });
    return result;
  });
});
