import {
  guestRows,
  resolveLinks,
  preserveCompanions,
  resolveGuestConflict,
  requireResolved,
} from './legacyLinks';
import { primaryMember, invitationMembers } from './primaryMember';
import { effectivePlan } from './effectivePlan';
import { eventZone } from './delivery';
import { standalonePhone } from './phone';
import * as admin from 'firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import * as functions from 'firebase-functions';
import { fromApp, inEurope } from './region';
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
  now: Timestamp,
  contact?: Data
) {
  const seats = getInvitedSeatCountFromData(source);
  const primary = contact
    ? primaryMember(source, contact)
    : (source.partyMembers?.[0] ?? source);
  const partner: Data = invitationMembers(source, contact ?? source)[1] ?? {};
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
    const rows = guestRows(guests);
    const tokens = await tx.get(
      db.collection('rsvpTokens').where('eventId', '==', original.ref.id)
    );
    const { linked, ambiguous, conflicts } = resolveLinks(
      rows,
      tokens,
      data.guestCount
    );
    if (conflicts.size) requireResolved();
    const ids = new Set(
      rows
        .filter(
          row =>
            row.contactId &&
            getInvitedSeatCountFromData(row) === 2 &&
            row.partyMembers?.[0]?.dietaryRestrictions == null &&
            !row.legacyCompanionOf
        )
        .map(row => identifier(row.contactId))
    );
    const contacts = new Map<string, Data>();
    if (ids.size) {
      const docs = await tx.getAll(
        ...Array.from(ids, id => db.collection('contacts').doc(id))
      );
      for (const doc of docs)
        if (doc.get('userId') === uid) contacts.set(doc.id, doc.data()!);
    }
    for (const row of rows) {
      if (row.legacyCompanionOf || linked.has(row)) continue;
      const contact = row.contactId ? contacts.get(row.contactId) : undefined;
      const copy = copyInvitation(row, ref.id, uid, now, contact);
      copies.push(
        ambiguous.has(row) ? { ...copy, ambiguousCompanion: true } : copy
      );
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
    [
      'guests',
      'rsvpTokens',
      'activities',
      'notifications',
      'invitationLogs',
    ].map(name => {
      const related = db.collection(name).where('eventId', '==', id);
      return tx.get(
        name === 'guests' || name === 'rsvpTokens'
          ? related
          : related.where('userId', '==', uid)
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
      // Starszy zapis bez tych pól też musi dać się usunąć.
      eventTitle: event.title ?? '',
      guestCount: event.guestCount ?? 0,
      eventDate: event.date ?? null,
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
  if (input.action === 'resolveGuestConflict')
    return resolveGuestConflict(tx, ref, event.guestCount, input);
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
  if (input.action === 'removeGuest' && !input.guestId)
    return invalid('Wybierz konkretne zaproszenie do usunięcia.');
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
  if (!guest || guest.legacyCompanionOf || guest.eventId !== ref.id)
    throw new HttpsError('not-found', 'Nie znaleziono gościa wydarzenia.');
  const before = {
    status: guest.status || 'pending',
    invitedSeatCount: getInvitedSeatCountFromData(guest),
    attendingCount: getAttendingCountFromData(guest),
  };
  if (
    (input.partyVersion ?? 0) !== (guest.partyVersion ?? 0) ||
    (input.replyVersion ?? 0) !== (guest.replyVersion ?? 0)
  ) {
    throw new HttpsError(
      'aborted',
      'Zaproszenie lub odpowiedź zmieniły się. Odśwież listę i sprawdź dane.'
    );
  }
  if (input.action === 'removeGuest') {
    if ((guest.checkedInCount ?? 0) > 0) {
      throw new HttpsError(
        'failed-precondition',
        'Gość jest na miejscu. Przed usunięciem cofnij obecność w panelu wejścia.'
      );
    }
    const tokens = await tx.get(
      db.collection('rsvpTokens').where('eventId', '==', ref.id)
    );
    if (!(await preserveCompanions(tx, [doc], { tokens })))
      throw new HttpsError(
        'failed-precondition',
        'Wpis należy do zaproszenia pary.'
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
    const primary = primaryMember(guest, person);
    const partner = {
      firstName: text(input.partner?.firstName),
      lastName: text(input.partner?.lastName),
      dietaryRestrictions: text(input.partner?.dietaryRestrictions),
    };
    const previousPartner = invitationMembers(guest, person)[1];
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
      return { id: doc.id, partyVersion: guest.partyVersion ?? 0 };
    // An editor may still send the old person's prefilled dietary text.
    if (
      replaced &&
      input.partner?.dietaryConfirmed !== true &&
      text(previousPartner?.dietaryRestrictions) === partner.dietaryRestrictions
    )
      partner.dietaryRestrictions = '';
    const expanded = seats > before.invitedSeatCount;
    if (
      (replaced || removed || expanded) &&
      !(await preserveCompanions(tx, [doc], {
        nextPartner: removed ? undefined : partner,
      }))
    )
      throw new HttpsError(
        'failed-precondition',
        'Wpis należy do zaproszenia pary.'
      );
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
          : previousPartner?.id ||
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
    const unresolved =
      !reset &&
      !removed &&
      !selectedIds.length &&
      before.attendingCount === 1 &&
      seats === 2 &&
      (status === 'accepted' || status === 'maybe');
    const attendingCount = unresolved
      ? before.attendingCount
      : attendingMemberIds.length;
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
  return {
    id: doc.id,
    ...(input.action === 'changeParty' && {
      partyVersion: (guest.partyVersion ?? 0) + 1,
    }),
  };
}

function updates(event: Data, delta: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(delta).map(([field, value]) => [
      field,
      Math.max(0, (event[field] || 0) + value),
    ])
  );
}

async function completeIfPast(tx: Transaction, uid: string, id: string) {
  const { ref, event } = await ownedEvent(tx, uid, id);
  return completeEvent(tx, ref, event, uid);
}

function completeEvent(
  tx: Transaction,
  ref: FirebaseFirestore.DocumentReference,
  event: Data,
  uid: string
) {
  const id = ref.id;
  if (event.status === 'cancelled' || event.status === 'completed')
    return { id, changed: false };
  if (!(event.date instanceof Timestamp))
    return invalid('Nieprawidłowy termin wydarzenia.');
  const now = Timestamp.now();
  const remaining = event.date.toMillis() - now.toMillis();
  if (remaining > 0)
    return { id, changed: false, retryAfterMs: Math.ceil(remaining) };

  const db = admin.firestore();
  const activity = db.collection('activities').doc();
  const message = `Zakończono wydarzenie "${event.title}"`;
  tx.update(ref, { status: 'completed', updatedAt: now });
  tx.create(activity, {
    type: 'event_updated',
    eventId: id,
    userId: uid,
    eventTitle: event.title,
    message,
    timestamp: now,
  });
  tx.create(db.collection('notifications').doc(), {
    userId: uid,
    eventId: id,
    activityId: activity.id,
    type: 'activity',
    priority: 'medium',
    title: 'Zakończone wydarzenie',
    message,
    actionUrl: `/dashboard/events/${id}`,
    actionLabel: 'Zobacz wydarzenie',
    read: false,
    timestamp: now,
    createdAt: now,
    expiresAt: null,
  });
  return { id, changed: true };
}

// Recheck each candidate in the same transaction as the history and notification.
// A page can change while the scheduler runs (reschedule, cancellation, deletion).
export async function finishDueEvents() {
  const db = admin.firestore();
  const due = db
    .collection('events')
    .where('status', 'in', ['active', 'draft'])
    .where('date', '<=', Timestamp.now())
    .orderBy('date', 'desc')
    .limit(50);
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  let completed = 0;
  let failures = 0;
  const stopAt = Date.now() + 240000;
  do {
    const page: FirebaseFirestore.QuerySnapshot = await (
      cursor ? due.startAfter(cursor) : due
    ).get();
    if (page.empty) break;
    for (let i = 0; i < page.docs.length; i += 5) {
      const results = await Promise.all(
        page.docs.slice(i, i + 5).map(async candidate => {
          try {
            return await db.runTransaction(async tx => {
              const event = (await tx.get(candidate.ref)).data();
              if (!event || !['active', 'draft'].includes(event.status))
                return false;
              const uid = event.userId;
              if (
                typeof uid !== 'string' ||
                !uid ||
                uid.includes('/') ||
                !(event.date instanceof Timestamp) ||
                typeof event.title !== 'string'
              )
                return false;
              if (!(await tx.get(db.collection('users').doc(uid))).exists)
                return false;
              return completeEvent(tx, candidate.ref, event, uid).changed;
            });
          } catch {
            failures++;
            functions.logger.error('Nie udało się zakończyć wydarzenia', {
              eventId: candidate.id,
            });
            return false;
          }
        })
      );
      completed += results.filter(Boolean).length;
      if (Date.now() >= stopAt) break;
    }
    cursor = page.docs[page.docs.length - 1];
    if (page.size < 50) break;
  } while (completed < 500 && Date.now() < stopAt);
  return { completed, failures };
}

export const completeScheduledEvents = inEurope()
  .runWith({ timeoutSeconds: 300, maxInstances: 1 })
  .pubsub.schedule('every 5 minutes')
  .onRun(async () => {
    const result = await finishDueEvents();
    functions.logger.info('Automatyczne zakończenie wydarzeń', result);
  });

export const eventCommand = fromApp().https.onCall(async (input, context) => {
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
      case 'completeIfPast':
        return completeIfPast(tx, uid, input.eventId);
      case 'create':
      case 'duplicate':
        result = await createEvent(tx, uid, input, profile);
        break;
      case 'delete':
        result = await deleteEvent(tx, uid, input.eventId);
        break;
      case 'resolveGuestConflict':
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
