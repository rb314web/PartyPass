import { eventZone } from './delivery';
import { accountUsage, planLimitsFor } from './contacts';
import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { getAppBaseUrl, getEmailJsConfig, sendEmailJs } from './emailjsClient';

const db = admin.firestore();

type GuestStatus = 'pending' | 'accepted' | 'declined' | 'maybe';

interface RSVPResponsePayload {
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

const MAX_TEXT_LENGTH = 2000;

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

async function getRSVPTokenByString(token: string) {
  const snap = await db
    .collection('rsvpTokens')
    .where('token', '==', token)
    .limit(1)
    .get();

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

interface InvitationCountState {
  status: GuestStatus;
  invitedSeatCount: number;
  attendingCount: number;
}

export function getInvitedSeatCountFromData(
  data: FirebaseFirestore.DocumentData
): number {
  if (typeof data.invitedSeatCount === 'number' && data.invitedSeatCount > 0) {
    return data.invitedSeatCount;
  }
  if (Array.isArray(data.partyMembers) && data.partyMembers.length >= 2) {
    return 2;
  }
  if (
    data.plusOneType === 'withDetails' ||
    data.plusOneType === 'withoutDetails'
  ) {
    return 2;
  }
  return 1;
}

export function getAttendingCountFromData(
  data: FirebaseFirestore.DocumentData
): number {
  if (typeof data.attendingCount === 'number') return data.attendingCount;
  const status = (data.status as GuestStatus) || 'pending';
  const invited = getInvitedSeatCountFromData(data);
  if (status === 'declined' || status === 'pending') return 0;
  if (
    Array.isArray(data.attendingMemberIds) &&
    data.attendingMemberIds.length
  ) {
    return data.attendingMemberIds.length;
  }
  if (status === 'accepted' || status === 'maybe') {
    return invited > 1 ? invited : 1;
  }
  return 0;
}

function getStatusSeatContribution(
  state: InvitationCountState
): Record<string, number> {
  const { status, invitedSeatCount, attendingCount } = state;
  switch (status) {
    case 'pending':
      return { pendingCount: invitedSeatCount };
    case 'accepted':
      return {
        acceptedCount: attendingCount,
        declinedCount: Math.max(0, invitedSeatCount - attendingCount),
      };
    case 'declined':
      return { declinedCount: invitedSeatCount };
    case 'maybe':
      return {
        maybeCount: attendingCount > 0 ? attendingCount : invitedSeatCount,
      };
    default:
      return {};
  }
}

export function invitationDelta(
  before: InvitationCountState,
  after: InvitationCountState
) {
  const a = getStatusSeatContribution(before),
    b = getStatusSeatContribution(after);
  const delta: Record<string, number> = {
    guestCount: after.invitedSeatCount - before.invitedSeatCount,
  };
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
    delta[key] = (b[key] || 0) - (a[key] || 0);
  return delta;
}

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
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  if (!email) return null;

  const firstName = (data.firstName as string) || '';
  const lastName = (data.lastName as string) || '';
  const name = `${firstName} ${lastName}`.trim() || 'Organizatorze';

  return { email, name };
}

async function shouldNotifyOrganizerByEmail(userId: string): Promise<boolean> {
  const settingsSnap = await db.collection('userSettings').doc(userId).get();
  if (!settingsSnap.exists) return true;

  const notifications = settingsSnap.data()?.notifications as
    | {
        email?: {
          enabled?: boolean;
          rsvpUpdates?: boolean;
          guestResponses?: boolean;
        };
      }
    | undefined;

  const email = notifications?.email;
  if (!email || email.enabled === false) return false;

  if (email.guestResponses === false || email.rsvpUpdates === false) {
    return false;
  }

  return true;
}

async function resolveGuestIdentity(
  eventGuestData: admin.firestore.DocumentData,
  ownerId: string
): Promise<{ name: string; email: string }> {
  if (isDocumentId(eventGuestData.contactId)) {
    const contactSnap = await db
      .collection('contacts')
      .doc(eventGuestData.contactId)
      .get();
    if (contactSnap.exists && contactSnap.get('userId') === ownerId) {
      const c = contactSnap.data()!;
      return {
        name: `${c.firstName || ''} ${c.lastName || ''}`.trim() || 'Gość',
        email: (c.email as string) || '',
      };
    }
  }

  return {
    name:
      `${eventGuestData.firstName || ''} ${eventGuestData.lastName || ''}`.trim() ||
      'Gość',
    email: (eventGuestData.email as string) || '',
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
    console.warn('Brak e-maila organizatora — pomijam powiadomienie RSVP');
    return;
  }

  const emailjs = getEmailJsConfig('rsvp_notification_template_id');
  if (!emailjs) {
    console.warn(
      'EmailJS nie skonfigurowany — powiadomienie RSVP nie zostało wysłane'
    );
    return;
  }

  const eventTitle = (params.eventData.title as string) || 'Wydarzenie';
  const status = params.response.status;
  const statusBadge =
    status === 'accepted'
      ? '✅ Potwierdził'
      : status === 'declined'
        ? '❌ Odmówił'
        : '❓ Może';

  const responseText =
    status === 'accepted'
      ? 'potwierdził obecność na'
      : status === 'declined'
        ? 'odmówił udziału w'
        : 'oznaczył „Może” dla';

  const eventUrl = `${getAppBaseUrl()}/dashboard/events/${params.eventId}`;

  await sendEmailJs(emailjs, {
    to_email: organizer.email,
    to_name: organizer.name,
    organizer_name: organizer.name,
    subject: `RSVP: ${params.guest.name} — ${STATUS_LABELS[status]}`,
    guest_name: params.guest.name,
    guest_email: params.guest.email,
    event_title: eventTitle,
    event_date: formatPlDate(params.eventData.date, params.eventData.timeZone),
    event_url: eventUrl,
    response_text: responseText,
    status_badge: statusBadge,
    response_status: status,
    previous_status: params.previousStatus,
    plusOne: formatPlusOne(
      params.response.plusOneType,
      params.response.plusOneDetails
    ),
    dietary_restrictions: params.response.dietaryRestrictions || '',
    notes: params.response.notes || '',
    accepted_count: Number(params.eventData.acceptedCount) || 0,
    pending_count: Number(params.eventData.pendingCount) || 0,
    declined_count: Number(params.eventData.declinedCount) || 0,
    total_guests: Number(params.eventData.guestCount) || 0,
    message: `${params.guest.name} ${responseText} „${eventTitle}”.`,
  });

}

/**
 * Przetwarza odpowiedź RSVP po stronie serwera (Admin SDK).
 * Jedyny dozwolony publiczny zapis RSVP — klient nie może już bezpośrednio
 * aktualizować guests/contacts bez ważnego tokenu.
 */
export const processRSVPResponse = functions.https.onCall(
  async (data: ProcessRSVPRequest) => {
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
  }
);

async function handleProcessRSVPResponse(
  data: ProcessRSVPRequest
): Promise<{ success: boolean }> {
  const token = typeof data?.token === 'string' ? data.token.trim() : '';
  const response = data?.response;

  if (!token || token.length > 512) {
    throw new functions.https.HttpsError(
      'invalid-argument',
      'Brak tokenu RSVP'
    );
  }

  if (!response || !VALID_STATUSES.includes(response.status)) {
    throw new functions.https.HttpsError(
      'invalid-argument',
      'Nieprawidłowy status odpowiedzi'
    );
  }

  const rsvpToken = await getRSVPTokenByString(token);
  if (!rsvpToken) {
    throw new functions.https.HttpsError('not-found', 'Token nie istnieje');
  }

  const eventGuestRef = db.collection('guests').doc(rsvpToken.eventGuestId);
  const eventRef = db.collection('events').doc(rsvpToken.eventId);
  const { eventGuestData, previousStatus } = await db.runTransaction(
    async tx => {
      const eventGuestSnap = await tx.get(eventGuestRef);
      const event = (await tx.get(eventRef)).data();
      const current = (
        await tx.get(db.collection('rsvpTokens').doc(rsvpToken.id))
      ).data();
      if (
        !event ||
        event.status === 'cancelled' ||
        !current ||
        current.token !== token ||
        current.eventId !== eventRef.id ||
        (current.eventGuestId || current.guestId) !== eventGuestRef.id ||
        invitationDeadline(event, parseDate(current.expiresAt)) < Date.now()
      )
        throw new functions.https.HttpsError(
          'failed-precondition',
          'Zaproszenie nie jest aktywne.'
        );

      if (!eventGuestSnap.exists) {
        throw new functions.https.HttpsError(
          'not-found',
          'Gość wydarzenia nie istnieje'
        );
      }

      const eventGuestData = eventGuestSnap.data()!;
      if (eventGuestData.eventId !== rsvpToken.eventId) {
        throw new functions.https.HttpsError(
          'permission-denied',
          'Token nie pasuje do gościa wydarzenia'
        );
      }

      const previousStatus =
        (eventGuestData.status as GuestStatus | undefined) || 'pending';
      const invitedSeatCount = getInvitedSeatCountFromData(eventGuestData);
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
          const members = new Set(
            (eventGuestData.partyMembers ?? []).map((m: { id: string }) => m.id)
          );
          attendingMemberIds = Array.from(new Set(response.attendingMemberIds));
          if (
            attendingMemberIds.length > invitedSeatCount ||
            (members.size && attendingMemberIds.some(key => !members.has(key)))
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

      if (
        attendingCount &&
        !attendingMemberIds.length &&
        Array.isArray(eventGuestData.partyMembers)
      ) {
        attendingMemberIds = eventGuestData.partyMembers
          .slice(0, attendingCount)
          .map((member: { id: string }) => member.id)
          .filter(Boolean);
      }

      const guestUpdate: admin.firestore.UpdateData<admin.firestore.DocumentData> =
        {
          status: response.status,
          respondedAt: now,
          updatedAt: now,
          attendingMemberIds,
          attendingCount,
        };

      const supportsPartner = invitedSeatCount > 1 || attendingCount === 2;
      if (
        supportsPartner &&
        response.plusOneType &&
        ['none', 'withDetails', 'withoutDetails'].includes(response.plusOneType)
      ) {
        guestUpdate.plusOneType = response.plusOneType;
      }
      if (supportsPartner && response.plusOneDetails) {
        guestUpdate.plusOneDetails = {
          firstName: trimText(response.plusOneDetails.firstName, 100) || '',
          lastName: trimText(response.plusOneDetails.lastName, 100) || '',
          dietaryRestrictions:
            trimText(response.plusOneDetails.dietaryRestrictions, 500) || '',
        };
      }

      if (
        Array.isArray(eventGuestData.partyMembers) &&
        response.memberDietary
      ) {
        guestUpdate.partyMembers = (
          eventGuestData.partyMembers as Array<Record<string, unknown>>
        ).map(member => {
          const id = member.id as string;
          const dietary = response.memberDietary?.[id];
          if (typeof dietary !== 'string') return member;
          return {
            ...member,
            dietaryRestrictions: dietary.trim().slice(0, 500),
          };
        });
      }

      const afterState: InvitationCountState = {
        status: response.status,
        invitedSeatCount:
          attendingCount === 2 && invitedSeatCount === 1 ? 2 : invitedSeatCount,
        attendingCount,
      };

      const dietaryRestrictions = trimText(
        response.dietaryRestrictions,
        MAX_TEXT_LENGTH
      );
      const notes = trimText(response.notes, MAX_TEXT_LENGTH);

      if (typeof response.notes === 'string')
        guestUpdate.rsvpNotes = notes ?? '';
      if (typeof response.dietaryRestrictions === 'string')
        guestUpdate.rsvpDietaryRestrictions = dietaryRestrictions ?? '';
      const extraSeats = afterState.invitedSeatCount - invitedSeatCount;
      if (extraSeats) {
        if (
          !event.allowPlusOne ||
          (event.maxGuests > 0 &&
            (event.guestCount || 0) + extraSeats > event.maxGuests)
        )
          throw new functions.https.HttpsError(
            'failed-precondition',
            'Brak wolnego miejsca dla osoby towarzyszącej.'
          );
        const plan = (
          await tx.get(db.collection('users').doc(event.userId))
        ).get('planType');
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
        const primary = eventGuestData.partyMembers?.[0] ?? {
          id: 'primary',
          role: 'primary',
          firstName: eventGuestData.firstName || '',
          lastName: eventGuestData.lastName || '',
        };
        const companion = {
          ...(guestUpdate.plusOneDetails as object),
          id: 'companion',
          role: 'companion',
        };
        guestUpdate.partyMembers = [primary, companion];
        guestUpdate.attendingMemberIds = [primary.id, companion.id];
        guestUpdate.invitationKind = 'individual_with_companion';
        guestUpdate.plusOneType = 'withDetails';
        guestUpdate.invitedSeatCount = afterState.invitedSeatCount;
      }
      const counters: Record<string, number> = {};
      for (const [key, change] of Object.entries(
        invitationDelta(beforeState, afterState)
      )) {
        if (change) counters[key] = Math.max(0, (event[key] || 0) + change);
      }
      // The timeline must follow the committed reply, regardless of email settings.
      if (previousStatus !== response.status && response.status !== 'pending') {
        const primary = eventGuestData.partyMembers?.[0] ?? eventGuestData;
        const guestName =
          [primary.firstName, primary.lastName].filter(Boolean).join(' ').trim() ||
          'Gość';
        tx.create(db.collection('activities').doc(), {
          userId: event.userId,
          eventId: eventRef.id,
          eventGuestId: eventGuestRef.id,
          type: `guest_${response.status}`,
          guestName,
          eventTitle: event.title || 'Wydarzenie',
          message: `${guestName}: ${STATUS_LABELS[response.status]}`,
          timestamp: now,
        });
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
      return { eventGuestData, previousStatus };
    }
  );

  const eventSnap = await db.collection('events').doc(rsvpToken.eventId).get();
  const eventData = eventSnap.exists ? eventSnap.data()! : null;

  if (eventData?.userId) {
    const guest = await resolveGuestIdentity(eventGuestData, eventData.userId);
    try {
      const refreshedEvent = await db
        .collection('events')
        .doc(rsvpToken.eventId)
        .get();
      await notifyOrganizerOfRsvp({
        eventId: rsvpToken.eventId,
        eventGuestId: rsvpToken.eventGuestId,
        organizerUserId: eventData.userId as string,
        eventData: refreshedEvent.data() || eventData,
        guest,
        response,
        previousStatus,
      });
    } catch (notifyError) {
      console.error('Nie udało się wysłać powiadomienia RSVP:', notifyError);
    }
  }

  return { success: true };
}

// Only return fields used by the public invitation. Never forward a contact document.
export const readInvitation = functions.https.onCall(async input => {
  const token = input?.token;
  if (typeof token !== 'string' || !token || token.length > 512) return null;
  const invitation = await getRSVPTokenByString(token);
  if (!invitation) return null;
  const { eventId, eventGuestId } = invitation;
  const [event, guest] = await Promise.all([
    db.collection('events').doc(eventId).get(),
    db.collection('guests').doc(eventGuestId).get(),
  ]);
  const data = guest.data();
  if (
    !event.exists ||
    event.get('status') === 'cancelled' ||
    !data ||
    data.eventId !== eventId
  )
    return null;
  const date = parseDate(event.get('date'));
  if (!date) return null;
  const deadline = invitationDeadline(event.data()!, invitation.expiresAt);
  const meta = {
    ...invitation,
    expiresAt: deadline,
  };
  if (deadline < Date.now())
    return {
      meta,
      guest: null,
      event: null,
      eventPassed: date.getTime() < Date.now(),
    };
  const details = event.data()!;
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
    ...(Number.isFinite(details.latitude) && Number.isFinite(details.longitude)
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
    ? (await db.collection('contacts').doc(data.contactId).get()).data()
    : null;
  const source =
    contact && contact.userId === event.get('userId') ? contact : data;
  const result: Record<string, unknown> = {};
  for (const key of [
    'status',
    'invitationKind',
    'invitedSeatCount',
    'attendingMemberIds',
    'attendingCount',
    'plusOneType',
    'plusOneDetails',
  ])
    if (data[key] !== undefined) result[key] = data[key];
  if (Array.isArray(data.partyMembers))
    result.partyMembers = data.partyMembers.map(
      (member: Record<string, unknown>) => ({
        id: member.id,
        role: member.role,
        firstName: member.firstName || '',
        lastName: member.lastName || '',
        dietaryRestrictions: member.dietaryRestrictions || '',
      })
    );
  for (const key of ['firstName', 'lastName', 'email'])
    result[key] = source[key] || '';
  result.notes = data.rsvpNotes ?? '';
  result.dietaryRestrictions =
    data.rsvpDietaryRestrictions ?? source.dietaryRestrictions ?? '';
  for (const key of ['invitedAt', 'respondedAt', 'createdAt', 'updatedAt'])
    result[key] = parseDate(data[key])?.getTime() ?? null;
  return { meta, guest: result, event: preview };
});
