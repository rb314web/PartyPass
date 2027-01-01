import { exceededRsvpLimit, RSVP_TEXT_LIMIT } from './rsvpLimits';
import { groupDiet, invitationDiet } from './invitationDiet';
import { hiddenCompanion, preserveCompanions } from './legacyLinks';
import { companionDetails, invitationMembers } from './primaryMember';
import { dailyEmailLimit, effectivePlan } from './effectivePlan';
import { eventZone } from './delivery';
import { accountUsage, planLimitsFor } from './contacts';
import * as functions from 'firebase-functions';
import { fromApp } from './region';
import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { rsvpNoticeMail } from './mailTemplates';
import {
  MAIL_SECRET,
  getAppBaseUrl,
  mailConfigured,
  nextServiceUsage,
  sendMail,
  serviceQuota,
} from './mailer';

const db = admin.firestore();

type GuestStatus = 'pending' | 'accepted' | 'declined' | 'maybe';

interface RSVPResponsePayload {
  groupDietary?: string;
  partyVersion?: number;
  replyVersion?: number;
  status: GuestStatus;
  dietaryRestrictions?: string;
  notes?: string;
  plusOne?: boolean;
  plusOneType?: 'none' | 'withoutDetails' | 'withDetails';
  plusOneDetails?: {
    firstName?: string;
    lastName?: string;
    dietaryRestrictions?: string;
  };
  attendingMemberIds?: string[];
  memberDietary?: Record<string, string>;
}

interface ProcessRSVPRequest {
  token: string;
  response: RSVPResponsePayload;
}

const VALID_STATUSES: GuestStatus[] = [
  'pending',
  'accepted',
  'declined',
  'maybe',
];

function parseDate(value: unknown): Date | undefined {
  if (value == null) return undefined;
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as admin.firestore.Timestamp).toDate();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? undefined : value;
  }
  return undefined;
}

function trimText(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function isDocumentId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !value.includes('/');
}

async function getRSVPTokenByString(
  token: string,
  tx?: FirebaseFirestore.Transaction
) {
  const query = db
    .collection('rsvpTokens')
    .where('token', '==', token)
    .limit(1);
  const snap = await (tx ? tx.get(query) : query.get());

  if (snap.empty) return null;

  const doc = snap.docs[0];
  const data = doc.data();
  const eventGuestId = data.eventGuestId || data.guestId;
  if (!isDocumentId(data.eventId) || !isDocumentId(eventGuestId)) return null;
  return {
    id: doc.id,
    eventGuestId,
    createdAt: parseDate(data.createdAt)?.getTime() ?? 0,
    isUsed: Boolean(data.isUsed),
    eventId: data.eventId,
    token: data.token as string,
    expiresAt: parseDate(data.expiresAt),
  };
}

// Każdy warunek obowiązuje także po przesunięciu daty wydarzenia.
function invitationDeadline(
  event: FirebaseFirestore.DocumentData,
  expiresAt?: Date
): number {
  const date = parseDate(event.date);
  if (!date) return 0;
  return Math.min(
    date.getTime(),
    parseDate(event.rsvpDeadline)?.getTime() ?? Infinity,
    expiresAt?.getTime() ?? Infinity
  );
}

export {
  invitationDelta,
  getInvitedSeatCountFromData,
  getAttendingCountFromData,
} from './invitationCounts';
import {
  invitationDelta,
  getInvitedSeatCountFromData,
  getAttendingCountFromData,
  InvitationCountState,
} from './invitationCounts';

const STATUS_LABELS: Record<GuestStatus, string> = {
  pending: 'Oczekuje',
  accepted: 'Potwierdził obecność',
  declined: 'Odmówił',
  maybe: 'Odpowiedział „Może”',
};

function formatPlDate(value: unknown, zone: unknown): string {
  const date = parseDate(value);
  if (!date) return '';
  return date.toLocaleDateString('pl-PL', {
    timeZone: eventZone(zone),
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function getOrganizerEmail(userId: string): Promise<{
  email: string;
  name: string;
} | null> {
  const userSnap = await db.collection('users').doc(userId).get();
  if (!userSnap.exists) return null;

  const data = userSnap.data()!;
  // Profil edytuje klient, więc adres pochodzi wyłącznie z Firebase Auth.
  const { email, emailVerified } = await admin.auth().getUser(userId);
  if (!email || !emailVerified) return null;

  const firstName = (data.firstName as string) || '';
  const lastName = (data.lastName as string) || '';
  const name = `${firstName} ${lastName}`.trim() || 'Organizatorze';

  return { email, name };
}

const DAILY_NOTICES_PER_INVITATION = 5;

// Osobny licznik, aby odpowiedzi gości nie zużywały limitu zaproszeń.
// Odpowiedzi na jedno wydarzenie zmieniają wspólne liczniki. Po wysyłce zaproszeń
// wielu gości odpowiada naraz i domyślne 5 prób transakcji nie wystarcza.
const BUSY_EVENT = { maxAttempts: 20 };

// Limit na zaproszenie nie pozwala jednemu gościowi wyczerpać całej puli.
async function reserveNotice(userId: string, eventGuestId: string) {
  const day = new Date().toISOString().slice(0, 10);
  const quota = db.collection('emailUsage').doc(day + '-' + userId + '-rsvp');
  return db.runTransaction(async tx => {
    const [usage, profile, service] = await tx.getAll(
      quota,
      db.collection('users').doc(userId),
      serviceQuota()
    );
    const serviceUsage = nextServiceUsage(service);
    const count = usage.data()?.count || 0;
    const fromGuest = usage.data()?.guests?.[eventGuestId] || 0;
    if (
      !serviceUsage ||
      count >= dailyEmailLimit(profile.data()) ||
      fromGuest >= DAILY_NOTICES_PER_INVITATION
    )
      return false;
    tx.set(serviceQuota(), serviceUsage);
    tx.set(
      quota,
      { userId, count: count + 1, guests: { [eventGuestId]: fromGuest + 1 } },
      { merge: true }
    );
    return true;
  }, BUSY_EVENT);
}

async function shouldNotifyOrganizerByEmail(userId: string): Promise<boolean> {
  const settingsSnap = await db.collection('userSettings').doc(userId).get();
  return organizerEmailEnabled(settingsSnap.data()?.notifications?.email);
}

export function organizerEmailEnabled(email?: {
  enabled?: boolean;
  rsvpUpdates?: boolean;
  guestResponses?: boolean;
}) {
  return (
    email?.enabled !== false &&
    email?.guestResponses !== false &&
    email?.rsvpUpdates !== false
  );
}

type GuestData = FirebaseFirestore.DocumentData;

function partyChanged(): never {
  throw new functions.https.HttpsError(
    'failed-precondition',
    'Skład zaproszenia się zmienił. Odśwież zaproszenie i sprawdź listę osób.',
    { reason: 'party-changed' }
  );
}

// Compare normalized, persisted values inside the transaction. Concurrent
// retries see the committed reply and produce no further notification.
function replyState(row: GuestData) {
  return JSON.stringify([
    row.status,
    getAttendingCountFromData(row),
    [...(row.attendingMemberIds ?? [])].sort(),
    row.rsvpNotes ?? '',
    row.rsvpDietaryRestrictions ?? '',
    row.groupDietary ?? '',
    (row.partyMembers ?? []).map((member: GuestData) => [
      member.id,
      member.dietaryRestrictions ?? '',
    ]),
    row.plusOneDetails?.dietaryRestrictions ?? '',
  ]);
}

function displayName(person: GuestData) {
  return [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
}

function describeReply(row: GuestData, contact: GuestData) {
  const members: GuestData[] = row.partyMembers;
  const attending = new Set(row.attendingMemberIds);
  const selected = members.filter(
    (member, index) =>
      row.status === 'declined' ||
      (member.id ? attending.has(member.id) : index < row.attendingCount)
  );
  const names = selected.map(member =>
    member === members[0]
      ? displayName(contact) || displayName(member) || 'Gość'
      : displayName(member) || 'Osoba towarzysząca'
  );
  const partner = members[1];
  return {
    name: names.join(' i ') || displayName(contact) || 'Gość',
    email: contact.email || '',
    companion:
      row.status !== 'declined' && partner && selected.includes(partner)
        ? partner
        : undefined,
  };
}

function formatPlusOne(
  plusOneType?: string,
  plusOneDetails?: {
    firstName?: string;
    lastName?: string;
    dietaryRestrictions?: string;
  }
): string {
  if (!plusOneType || plusOneType === 'none') return '';
  if (plusOneType === 'withoutDetails')
    return 'Osoba towarzysząca (bez danych)';
  if (plusOneDetails) {
    const name =
      `${plusOneDetails.firstName || ''} ${plusOneDetails.lastName || ''}`.trim();
    const diet = plusOneDetails.dietaryRestrictions || '';
    return [name || 'Osoba towarzysząca', diet && `Dieta: ${diet}`]
      .filter(Boolean)
      .join(' · ');
  }
  return 'Osoba towarzysząca';
}

async function notifyOrganizerOfRsvp(params: {
  eventId: string;
  eventGuestId: string;
  organizerUserId: string;
  eventData: admin.firestore.DocumentData;
  guest: { name: string; email: string };
  response: RSVPResponsePayload;
  previousStatus: GuestStatus;
}): Promise<void> {
  if (params.response.status === 'pending') return;

  const notify = await shouldNotifyOrganizerByEmail(params.organizerUserId);
  if (!notify) return;

  const organizer = await getOrganizerEmail(params.organizerUserId);
  if (!organizer) {
    console.warn(
      'Brak potwierdzonego e-maila organizatora — pomijam powiadomienie RSVP'
    );
    return;
  }

  if (!mailConfigured()) {
    console.warn('Brak BREVO_API_KEY — powiadomienie RSVP nie zostało wysłane');
    return;
  }

  if (!(await reserveNotice(params.organizerUserId, params.eventGuestId))) {
    console.warn('Dzienny limit powiadomień RSVP — pomijam e-mail');
    return;
  }

  const eventTitle = (params.eventData.title as string) || 'Wydarzenie';
  const status = params.response.status;
  const action = {
    accepted: 'potwierdza obecność',
    declined: 'nie weźmie udziału',
    maybe: 'jeszcze nie wie, czy przyjdzie',
  }[status];
  const total = Number(params.eventData.guestCount) || 0;
  const accepted = Number(params.eventData.acceptedCount) || 0;

  await sendMail({
    to: organizer.email,
    name: organizer.name,
    subject: `RSVP: ${params.guest.name} — ${STATUS_LABELS[status]}`,
    ...rsvpNoticeMail({
      organizer: organizer.name,
      guest: params.guest.name,
      message: `${params.guest.name}: ${action}.`,
      rows: [
        ['Wydarzenie', eventTitle],
        [
          'Kiedy',
          formatPlDate(params.eventData.date, params.eventData.timeZone),
        ],
        [
          'Poprzednio',
          params.previousStatus === 'pending'
            ? undefined
            : STATUS_LABELS[params.previousStatus],
        ],
        ['E-mail gościa', params.guest.email],
        [
          'Z kim',
          formatPlusOne(
            params.response.plusOneType,
            params.response.plusOneDetails
          ),
        ],
        ['Dieta', params.response.dietaryRestrictions],
        ['Uwagi', params.response.notes],
        ['Potwierdzeni', `${accepted} z ${total}`],
      ],
      url: `${getAppBaseUrl()}/dashboard/events/${params.eventId}`,
    }),
  });
}

/**
 * Przetwarza odpowiedź RSVP po stronie serwera (Admin SDK).
 * Jedyny dozwolony publiczny zapis RSVP — klient nie może już bezpośrednio
 * aktualizować guests/contacts bez ważnego tokenu.
 */
export const processRSVPResponse = fromApp()
  .runWith({ memory: '512MB', secrets: [MAIL_SECRET] })
  .https.onCall(async (data: ProcessRSVPRequest) => {
    try {
      return await handleProcessRSVPResponse(data);
    } catch (error) {
      if (error instanceof functions.https.HttpsError) {
        throw error;
      }
      console.error('processRSVPResponse — nieobsłużony błąd:', error);
      throw new functions.https.HttpsError(
        'internal',
        'Nie udało się zapisać odpowiedzi RSVP'
      );
    }
  });

async function handleProcessRSVPResponse(
  data: ProcessRSVPRequest
): Promise<{ success: boolean }> {
  const token = typeof data?.token === 'string' ? data.token.trim() : '';
  const submitted = data?.response;

  if (!token || token.length > 512) {
    throw new functions.https.HttpsError(
      'invalid-argument',
      'Brak tokenu RSVP'
    );
  }

  if (!submitted || !VALID_STATUSES.includes(submitted.status)) {
    throw new functions.https.HttpsError(
      'invalid-argument',
      'Nieprawidłowy status odpowiedzi'
    );
  }

  // Older clients submit hidden diet and companion fields on decline.
  const response: RSVPResponsePayload =
    submitted.status === 'declined'
      ? {
          status: submitted.status,
          partyVersion: submitted.partyVersion,
          replyVersion: submitted.replyVersion,
          notes: submitted.notes,
        }
      : submitted;
  const limit = exceededRsvpLimit(response);
  if (limit) {
    throw new functions.https.HttpsError(
      'invalid-argument',
      `Przekroczono limit ${limit} znaków. Skróć tekst i spróbuj ponownie.`,
      { reason: 'text-too-long', limit }
    );
  }
  const rsvpToken = await getRSVPTokenByString(token);
  if (!rsvpToken) {
    throw new functions.https.HttpsError('not-found', 'Token nie istnieje');
  }

  const eventGuestRef = db.collection('guests').doc(rsvpToken.eventGuestId);
  const eventRef = db.collection('events').doc(rsvpToken.eventId);
  const notification = await db.runTransaction(async tx => {
    const eventGuestSnap = await tx.get(eventGuestRef);
    const event = (await tx.get(eventRef)).data();
    const current = (
      await tx.get(db.collection('rsvpTokens').doc(rsvpToken.id))
    ).data();
    if (
      !event ||
      event.status === 'cancelled' ||
      event.status === 'completed' ||
      !current ||
      current.token !== token ||
      current.eventId !== eventRef.id ||
      (current.eventGuestId || current.guestId) !== eventGuestRef.id ||
      invitationDeadline(event, parseDate(current.expiresAt)) <= Date.now()
    )
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Zaproszenie nie jest aktywne.'
      );

    if (!eventGuestSnap.exists || eventGuestSnap.get('legacyCompanionOf')) {
      throw new functions.https.HttpsError(
        'not-found',
        'Gość wydarzenia nie istnieje'
      );
    }

    const stored = eventGuestSnap.data()!;
    if (stored.eventId !== rsvpToken.eventId) {
      throw new functions.https.HttpsError(
        'permission-denied',
        'Token nie pasuje do gościa wydarzenia'
      );
    }

    const contact = isDocumentId(stored.contactId)
      ? (await tx.get(db.collection('contacts').doc(stored.contactId))).data()
      : undefined;
    const source =
      contact && contact.userId === event.userId ? contact : stored;
    const members = invitationMembers(stored, source);
    const eventGuestData: GuestData = {
      ...stored,
      partyMembers: members,
      groupDietary:
        members.length > 1 ? groupDiet(stored, source.dietaryRestrictions) : '',
      rsvpDietaryRestrictions:
        stored.rsvpDietaryRestrictions ?? source.dietaryRestrictions ?? '',
    };
    const version = eventGuestData.partyVersion ?? 0;
    const stale = (response.partyVersion ?? 0) !== version;
    // A repeated request that just added a companion can be acknowledged
    // without changing the new party. All other stale replies must reload.
    const replayExpansion =
      stale &&
      response.plusOne === true &&
      response.status === 'accepted' &&
      (response.partyVersion ?? 0) === version - 1 &&
      eventGuestData.partyMembers?.[1]?.id === 'companion' &&
      JSON.stringify(companionDetails(eventGuestData.plusOneDetails)) ===
        JSON.stringify(companionDetails(response.plusOneDetails));
    if (stale && !replayExpansion) partyChanged();

    const previousStatus =
      (eventGuestData.status as GuestStatus | undefined) || 'pending';
    const invitedSeatCount = getInvitedSeatCountFromData(eventGuestData);
    if (invitedSeatCount === 1 && response.attendingMemberIds?.length)
      partyChanged();
    if (
      invitedSeatCount > 1 &&
      !replayExpansion &&
      (response.status === 'accepted' || response.status === 'maybe') &&
      (!Array.isArray(response.attendingMemberIds) ||
        !response.attendingMemberIds.length)
    )
      partyChanged();
    const beforeState: InvitationCountState = {
      status: previousStatus,
      invitedSeatCount,
      attendingCount: getAttendingCountFromData(eventGuestData),
    };

    const now = FieldValue.serverTimestamp();

    let attendingMemberIds: string[] = [];
    let attendingCount = 0;

    if (response.status === 'accepted' || response.status === 'maybe') {
      if (
        Array.isArray(response.attendingMemberIds) &&
        response.attendingMemberIds.length &&
        invitedSeatCount > 1
      ) {
        const memberIds = new Set(members.map(m => m.id));
        attendingMemberIds = Array.from(new Set(response.attendingMemberIds));
        if (
          attendingMemberIds.length > invitedSeatCount ||
          attendingMemberIds.some(key => !memberIds.has(key))
        )
          throw new functions.https.HttpsError(
            'invalid-argument',
            'Nieprawidłowa lista osób.'
          );
        attendingCount = attendingMemberIds.length;
      } else if (response.status === 'accepted' && response.plusOne) {
        attendingCount = 2;
      } else {
        attendingCount = invitedSeatCount > 1 ? invitedSeatCount : 1;
      }
    }

    if (attendingCount && !attendingMemberIds.length) {
      attendingMemberIds = members
        .slice(0, attendingCount)
        .map(member => member.id);
    }

    const guestUpdate: admin.firestore.UpdateData<admin.firestore.DocumentData> =
      {
        status: response.status,
        respondedAt: now,
        replyVersion: FieldValue.increment(1),
        updatedAt: now,
        attendingMemberIds,
        attendingCount,
      };

    if (
      members.length !== stored.partyMembers?.length ||
      members.some((member, i) => member.id !== stored.partyMembers?.[i]?.id)
    )
      guestUpdate.partyMembers = members;
    if (response.memberDietary) {
      guestUpdate.partyMembers = members.map(member => {
        const id = member.id as string;
        const dietary = response.memberDietary?.[id];
        if (!attendingMemberIds.includes(id) || typeof dietary !== 'string')
          return member;
        return {
          ...member,
          dietaryRestrictions: dietary.trim(),
        };
      });
    }

    const editedPartner = (
      guestUpdate.partyMembers as GuestData[] | undefined
    )?.[1];
    if (
      editedPartner &&
      attendingMemberIds.includes(editedPartner.id) &&
      typeof response.memberDietary?.[editedPartner.id] === 'string'
    ) {
      guestUpdate.plusOneDetails = {
        firstName: editedPartner.firstName || '',
        lastName: editedPartner.lastName || '',
        dietaryRestrictions: editedPartner.dietaryRestrictions,
      };
    }

    const afterState: InvitationCountState = {
      status: response.status,
      invitedSeatCount:
        attendingCount === 2 && invitedSeatCount === 1 ? 2 : invitedSeatCount,
      attendingCount,
    };

    const dietaryRestrictions = trimText(
      response.dietaryRestrictions,
      RSVP_TEXT_LIMIT
    );
    const notes = trimText(response.notes, RSVP_TEXT_LIMIT);

    if (typeof response.notes === 'string') guestUpdate.rsvpNotes = notes ?? '';
    if (invitedSeatCount > 1 && !replayExpansion) {
      if (typeof response.groupDietary === 'string')
        guestUpdate.groupDietary =
          trimText(response.groupDietary, RSVP_TEXT_LIMIT) ?? '';
      else if (typeof response.dietaryRestrictions === 'string')
        guestUpdate.groupDietary = groupDiet(
          {
            partyMembers: members,
            rsvpDietaryRestrictions: dietaryRestrictions,
          },
          source.dietaryRestrictions
        );
    } else if (typeof response.dietaryRestrictions === 'string') {
      guestUpdate.rsvpDietaryRestrictions = dietaryRestrictions ?? '';
    }
    const extraSeats = afterState.invitedSeatCount - invitedSeatCount;
    const checkReplyVersion = () => {
      if ((response.replyVersion ?? 0) !== (stored.replyVersion ?? 0)) {
        throw new functions.https.HttpsError(
          'failed-precondition',
          'Odpowiedź została zmieniona. Odśwież zaproszenie.',
          { reason: 'reply-changed' }
        );
      }
    };
    if (extraSeats) {
      // A real expansion cannot be a no-op. A repeated expansion already has two seats.
      checkReplyVersion();
      if (
        !event.allowPlusOne ||
        (event.maxGuests > 0 &&
          (event.guestCount || 0) + extraSeats > event.maxGuests)
      )
        throw new functions.https.HttpsError(
          'failed-precondition',
          'Brak wolnego miejsca dla osoby towarzyszącej.'
        );
      const profile = await tx.get(db.collection('users').doc(event.userId));
      const plan = effectivePlan(profile.data());
      const quota = planLimitsFor(plan);
      if (
        Number.isFinite(quota.guests) &&
        (await accountUsage(tx, event.userId)).guests + extraSeats >
          quota.guests
      ) {
        throw new functions.https.HttpsError(
          'resource-exhausted',
          'Osiągnięto limit gości.'
        );
      }
      const primary = {
        ...members[0],
        dietaryRestrictions:
          guestUpdate.rsvpDietaryRestrictions ??
          eventGuestData.rsvpDietaryRestrictions,
      };
      guestUpdate.groupDietary = '';
      const details = companionDetails(response.plusOneDetails);
      guestUpdate.plusOneDetails = details;
      const companion = {
        ...details,
        id: 'companion',
        role: 'companion',
      };
      guestUpdate.partyMembers = [primary, companion];
      guestUpdate.attendingMemberIds = [primary.id, companion.id];
      guestUpdate.plusOne = true;
      guestUpdate.invitationKind = 'individual_with_companion';
      guestUpdate.plusOneType = 'withDetails';
      guestUpdate.invitedSeatCount = afterState.invitedSeatCount;
      guestUpdate.partyVersion = version + 1;
    }
    const committed = { ...eventGuestData, ...guestUpdate };
    if (replyState(committed) === replyState(eventGuestData)) return null;
    if (stale) partyChanged();
    // Identical retries above are harmless, even after the version advanced.
    checkReplyVersion();
    const guest = describeReply(committed, source);
    const counters: Record<string, number> = {};
    for (const [key, change] of Object.entries(
      invitationDelta(beforeState, afterState)
    )) {
      if (change) counters[key] = Math.max(0, (event[key] || 0) + change);
    }
    if (
      !(await preserveCompanions(tx, [eventGuestSnap], {
        replying: true,
        nextPartner: extraSeats ? committed.plusOneDetails : undefined,
      }))
    )
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Wpis należy do zaproszenia pary.'
      );
    // The timeline must follow the committed reply, regardless of email settings.
    if (response.status !== 'pending') {
      const guestName = guest.name;
      const activity = db.collection('activities').doc();
      if (previousStatus !== response.status)
        tx.create(db.collection('notifications').doc(), {
          userId: event.userId,
          eventId: eventRef.id,
          activityId: activity.id,
          type: 'activity',
          priority: 'medium',
          title: 'Nowa odpowiedź gościa',
          message: `${guestName}: ${STATUS_LABELS[response.status]} (${event.title || 'Wydarzenie'})`,
          actionUrl: `/dashboard/events/${eventRef.id}`,
          actionLabel: 'Zobacz wydarzenie',
          read: false,
          timestamp: now,
          createdAt: now,
          expiresAt: null,
        });
      tx.create(activity, {
        userId: event.userId,
        eventId: eventRef.id,
        eventGuestId: eventGuestRef.id,
        type: `guest_${response.status}`,
        guestName,
        eventTitle: event.title || 'Wydarzenie',
        message: `${guestName}: ${STATUS_LABELS[response.status]}`,
        timestamp: now,
      });
      if (previousStatus !== response.status)
        tx.create(db.collection('analytics').doc(), {
          userId: event.userId,
          eventId: rsvpToken.eventId,
          metricType: 'guest_responded',
          value: 1,
          timestamp: now,
        });
    }
    tx.update(eventGuestRef, guestUpdate);
    if (Object.keys(counters).length) tx.update(eventRef, counters);
    return {
      eventId: eventRef.id,
      eventGuestId: eventGuestRef.id,
      organizerUserId: event.userId as string,
      eventData: { ...event, ...counters },
      guest,
      response: {
        status: response.status,
        plusOneType: guest.companion
          ? ('withDetails' as const)
          : ('none' as const),
        plusOneDetails: guest.companion,
        notes: committed.rsvpNotes,
        dietaryRestrictions: invitationDiet(committed),
      },
      previousStatus,
    };
  }, BUSY_EVENT);

  if (notification?.organizerUserId) {
    try {
      await notifyOrganizerOfRsvp(notification);
    } catch (notifyError) {
      console.error('Nie udało się wysłać powiadomienia RSVP:', notifyError);
    }
  }

  return { success: true };
}

// Only return fields used by the public invitation. Never forward a contact document.
// Więcej pamięci to też szybszy procesor, a gość czeka na pierwszy start funkcji.
export const readInvitation = fromApp().runWith({ memory: '1GB' }).https.onCall(async input => {
  const token = input?.token;
  if (typeof token !== 'string' || !token || token.length > 512) return null;
  return db.runTransaction(
    async tx => {
      const invitation = await getRSVPTokenByString(token, tx);
      if (!invitation) return null;
      const { eventId, eventGuestId } = invitation;
      const [event, guest] = await Promise.all([
        tx.get(db.collection('events').doc(eventId)),
        tx.get(db.collection('guests').doc(eventGuestId)),
      ]);
      const data = guest.data();
      if (
        !event.exists ||
        !data ||
        data.eventId !== eventId ||
        (await hiddenCompanion(tx, guest, event.get('guestCount')))
      )
        return null;
      const date = parseDate(event.get('date'));
      if (!date) return null;
      const deadline = invitationDeadline(event.data()!, invitation.expiresAt);
      const meta = {
        ...invitation,
        expiresAt: deadline,
      };
      const now = Date.now();
      const completed = event.get('status') === 'completed';
      const cancelled = event.get('status') === 'cancelled';
      const details = event.data()!;
      if (cancelled || completed || deadline <= now) {
        const eventPassed = completed || date.getTime() <= now;
        return {
          meta,
          guest: null,
          event: null,
          eventPassed,
          cancelled,
          // Until the event starts the guest still needs to know what was called
          // off or where to go. Afterwards an old link reveals nothing.
          closed: eventPassed
            ? null
            : {
                timeZone: eventZone(details.timeZone),
                title: details.title || '',
                date: date.getTime(),
                location: details.location || '',
                organizerEmail: details.organizerEmail || '',
                organizerPhone: details.organizerPhone || '',
                status: data.status || 'pending',
              },
        };
      }
      const preview = {
        timeZone: eventZone(details.timeZone),
        title: details.title || '',
        ...(typeof details.coverPattern === 'string'
          ? { coverPattern: details.coverPattern }
          : {}),
        description: details.description || '',
        date: date.getTime(),
        rsvpDeadline: deadline < date.getTime() ? deadline : null,
        location: details.location || '',
        ...(Number.isFinite(details.latitude) &&
        Number.isFinite(details.longitude)
          ? { latitude: details.latitude, longitude: details.longitude }
          : {}),
        dresscode: details.dresscode || '',
        additionalInfo: details.additionalInfo || '',
        organizerEmail: details.organizerEmail || '',
        organizerPhone: details.organizerPhone || '',
        allowPlusOne: details.allowPlusOne === true,
        requireRSVP: details.requireRSVP !== false,
      };
      const contact = isDocumentId(data.contactId)
        ? (await tx.get(db.collection('contacts').doc(data.contactId))).data()
        : null;
      const source =
        contact && contact.userId === event.get('userId') ? contact : data;
      const result: Record<string, unknown> = {
        partyVersion: data.partyVersion ?? 0,
        replyVersion: data.replyVersion ?? 0,
      };
      for (const key of [
        'status',
        'invitationKind',
        'invitedSeatCount',
        'attendingMemberIds',
        'attendingCount',
        'plusOneType',
      ])
        if (data[key] !== undefined) result[key] = data[key];
      const members = invitationMembers(data, source);
      if (members.length === 1) {
        result.invitationKind = 'individual';
        result.plusOneType = 'none';
      } else {
        result.plusOneDetails = companionDetails(members[1]);
      }
      result.partyMembers = members.map(member => ({
        id: member.id,
        role: member.role,
        firstName: member.firstName || '',
        lastName: member.lastName || '',
        dietaryRestrictions: member.dietaryRestrictions || '',
      }));
      for (const key of ['firstName', 'lastName', 'email'])
        result[key] = source[key] || '';
      result.notes = data.rsvpNotes ?? '';
      result.dietaryRestrictions =
        getInvitedSeatCountFromData(data) > 1
          ? groupDiet(data, source.dietaryRestrictions)
          : (data.rsvpDietaryRestrictions ?? source.dietaryRestrictions ?? '');
      for (const key of ['invitedAt', 'respondedAt', 'createdAt', 'updatedAt'])
        result[key] = parseDate(data[key])?.getTime() ?? null;
      return { meta, guest: result, event: preview };
    },
    { readOnly: true }
  );
});
