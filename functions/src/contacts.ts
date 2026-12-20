import * as admin from 'firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import * as functions from 'firebase-functions';
import { randomUUID } from 'crypto';

const { HttpsError } = functions.https;
type Data = FirebaseFirestore.DocumentData;
export const limits = {
  starter: { events: 10, contacts: 50, guests: 50 },
  pro: { events: 50, contacts: 1000, guests: 500 },
  enterprise: { events: Infinity, contacts: Infinity, guests: Infinity },
};
export function planLimitsFor(plan: unknown) {
  return plan === 'enterprise'
    ? limits.enterprise
    : plan === 'pro'
      ? limits.pro
      : limits.starter;
}

// Plany obejmują wszystkie zapisane wydarzenia, także zakończone i anulowane.
export async function accountUsage(
  tx: FirebaseFirestore.Transaction,
  uid: string
) {
  const events = await tx.get(
    admin
      .firestore()
      .collection('events')
      .where('userId', '==', uid)
      .select('guestCount')
  );
  return {
    events: events.size,
    guests: events.docs.reduce(
      (sum, event) => sum + (event.get('guestCount') || 0),
      0
    ),
  };
}
function id(value: unknown) {
  if (typeof value !== 'string' || !value || value.includes('/'))
    throw new HttpsError('invalid-argument', 'Nieprawidłowy identyfikator.');
  return value;
}
function text(value: unknown, max = 10000) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > max)
    throw new HttpsError('invalid-argument', 'Nieprawidłowe dane kontaktu.');
  return value.trim();
}
export function cleanContact(input: Data) {
  const firstName = text(input.firstName, 200),
    lastName = text(input.lastName, 200),
    email = text(input.email, 254).toLowerCase(),
    phone = text(input.phone, 50);
  if (
    !firstName ||
    !lastName ||
    !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)
  )
    throw new HttpsError(
      'invalid-argument',
      'Sprawdź imię, nazwisko i e-mail.'
    );
  if (
    phone &&
    (!/^\+?[\d ().-]+$/.test(phone) ||
      !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))
  )
    throw new HttpsError('invalid-argument', 'Sprawdź numer telefonu.');
  const tags = input.tags ?? [];
  if (!Array.isArray(tags) || tags.length > 100)
    throw new HttpsError('invalid-argument', 'Nieprawidłowe tagi.');
  return {
    firstName,
    lastName,
    email,
    phone,
    notes: text(input.notes),
    dietaryRestrictions: text(input.dietaryRestrictions),
    tags: [...new Set(tags.map(v => text(v, 100)).filter(Boolean))],
  };
}
export function checkSeats(
  event: Data,
  kind: string,
  used: number,
  limit: number
) {
  if (event.status !== 'active')
    throw new HttpsError('failed-precondition', 'Wydarzenie nie jest aktywne.');
  if (!['individual', 'couple', 'individual_with_companion'].includes(kind))
    throw new HttpsError('invalid-argument', 'Nieznany typ zaproszenia.');
  if (kind === 'individual_with_companion' && !event.allowPlusOne)
    throw new HttpsError(
      'failed-precondition',
      'Wydarzenie nie przewiduje osób towarzyszących.'
    );
  const seats = kind === 'individual' ? 1 : 2;
  if (event.maxGuests > 0 && (event.guestCount || 0) + seats > event.maxGuests)
    throw new HttpsError('resource-exhausted', 'Brak wolnych miejsc.');
  if (used + seats > limit)
    throw new HttpsError(
      'resource-exhausted',
      'Osiągnięto limit gości w planie.'
    );
  return seats;
}
function owned(data: Data | undefined, uid: string): Data {
  if (!data || data.userId !== uid)
    throw new HttpsError('permission-denied', 'Brak dostępu do danych.');
  return data;
}
export function guestSnapshot(contact: Data) {
  return {
    firstName: contact.firstName || '',
    lastName: contact.lastName || '',
    email: contact.email || '',
    phone: contact.phone || '',
    dietaryRestrictions: contact.dietaryRestrictions || '',
  };
}
export const contactCommand = functions.https.onCall(
  async (payload, context) => {
    const uid = context.auth?.uid;
    if (!uid || (payload?.userId && payload.userId !== uid))
      throw new HttpsError('permission-denied', 'Brak dostępu.');
    const { action, data = {}, contactId, version } = payload ?? {};
    const db = admin.firestore();
    const contacts = db.collection('contacts');
    const ref =
      action === 'create' ? contacts.doc() : contacts.doc(id(contactId));
    const lock = db.collection('contactWrites').doc(uid);
    return db.runTransaction(async tx => {
      // Serializuj zapisy na koncie także wtedy, gdy lista jest jeszcze pusta.
      const state = await tx.get(lock);
      const profile = await tx.get(db.collection('users').doc(uid));
      const quota = planLimitsFor(profile.get('planType'));
      const previous =
        action === 'create'
          ? undefined
          : owned((await tx.get(ref)).data(), uid);
      const now = Timestamp.now();
      if (
        previous &&
        version != null &&
        version !==
          Math.floor((previous.updatedAt ?? previous.createdAt)?.toMillis())
      ) {
        throw new HttpsError(
          'aborted',
          'Kontakt zmienił się w innym oknie. Odśwież listę i spróbuj ponownie.'
        );
      }
      if (action === 'delete' && previous) {
        const linked = await tx.get(
          db.collection('guests').where('contactId', '==', ref.id)
        );
        const refs = Array.from(
          new Set(linked.docs.map(d => id(d.get('eventId'))))
        );
        const events = await Promise.all(
          refs.map(eventId => tx.get(db.collection('events').doc(eventId)))
        );
        const allowed = new Set(
          events.filter(e => e.get('userId') === uid).map(e => e.id)
        );
        for (const guest of linked.docs) {
          if (!allowed.has(guest.get('eventId'))) continue;
          tx.update(guest.ref, {
            ...guestSnapshot(previous),
            ...(!guest.get('partyMembers')?.length
              ? {
                  partyMembers: [
                    {
                      id: randomUUID(),
                      role: 'primary',
                      firstName: previous.firstName || '',
                      lastName: previous.lastName || '',
                    },
                  ],
                }
              : {}),
            contactId: FieldValue.delete(),
            updatedAt: now,
          });
        }
        tx.delete(ref);
        tx.set(lock, { updatedAt: now }, { merge: true });
        return { id: ref.id };
      }
      if (action === 'invite' && previous) {
        const eventRef = db.collection('events').doc(id(payload.eventId));
        const event = owned((await tx.get(eventRef)).data(), uid);
        const guests = db.collection('guests');
        const duplicate = await tx.get(
          guests
            .where('eventId', '==', eventRef.id)
            .where('contactId', '==', ref.id)
            .limit(1)
        );
        if (!duplicate.empty)
          throw new HttpsError(
            'already-exists',
            'Kontakt już jest na liście gości.'
          );
        const { guests: used } = await accountUsage(tx, uid);
        const kind =
          data.invitationKind ??
          (data.plusOneType && data.plusOneType !== 'none'
            ? 'individual_with_companion'
            : 'individual');
        const seats = checkSeats(event, kind, used, quota.guests);
        const primary = {
          id: randomUUID(),
          role: 'primary',
          firstName: previous.firstName,
          lastName: previous.lastName,
          dietaryRestrictions: previous.dietaryRestrictions || '',
        };
        const extra = data.plusOneDetails;
        const partner = {
          firstName: text(extra?.firstName, 200),
          lastName: text(extra?.lastName, 200),
          dietaryRestrictions: text(extra?.dietaryRestrictions),
        };
        const guest = {
          eventId: eventRef.id,
          contactId: ref.id,
          userId: uid,
          status: 'pending',
          invitationKind: kind,
          invitedSeatCount: seats,
          attendingCount: 0,
          attendingMemberIds: [],
          eventSpecificNotes: text(data.eventSpecificNotes),
          partyMembers:
            seats === 1
              ? [primary]
              : [
                  primary,
                  {
                    ...partner,
                    id: randomUUID(),
                    role: kind === 'couple' ? 'partner' : 'companion',
                  },
                ],
          plusOneType: seats === 1 ? 'none' : 'withDetails',
          ...(seats === 2 ? { plusOneDetails: partner } : {}),
        };
        const guestRef = guests.doc();
        tx.create(guestRef, { ...guest, invitedAt: now, createdAt: now });
        tx.update(eventRef, {
          pendingCount: FieldValue.increment(seats),
          guestCount: FieldValue.increment(seats),
          updatedAt: now,
        });
        tx.set(lock, { updatedAt: now }, { merge: true });
        return {
          id: guestRef.id,
          guest: { ...guest, ...guestSnapshot(previous) },
          time: now.toMillis(),
        };
      }
      if (action !== 'create' && action !== 'update')
        throw new HttpsError('invalid-argument', 'Nieznana operacja.');
      const contact = cleanContact({ ...previous, ...data });
      const mine = contacts.where('userId', '==', uid);
      if (
        !previous &&
        Number.isFinite(quota.contacts) &&
        (await tx.get(mine.count())).data().count >= quota.contacts
      )
        throw new HttpsError(
          'resource-exhausted',
          'Osiągnięto limit kontaktów.'
        );
      // Older versions preserved case and whitespace. Only use indexed lookups
      // once all existing addresses on this account are canonical.
      const indexed = state.get('normalized') === true;
      const duplicates = await tx.get(
        indexed
          ? mine.where('email', '==', contact.email).limit(2)
          : mine.select('email')
      );
      const canonical = (item: FirebaseFirestore.DocumentSnapshot) =>
        String(item.get('email') ?? '')
          .trim()
          .toLowerCase();
      if (
        duplicates.docs.some(
          item => item.id !== ref.id && canonical(item) === contact.email
        )
      )
        throw new HttpsError(
          'already-exists',
          'Kontakt z tym e-mailem już istnieje.'
        );
      const normalized =
        indexed ||
        duplicates.docs.every(
          item => item.id === ref.id || canonical(item) === item.get('email')
        );
      tx.set(lock, { updatedAt: now, normalized }, { merge: true });
      tx.set(
        ref,
        {
          ...contact,
          userId: uid,
          updatedAt: now,
          ...(!previous ? { createdAt: now } : {}),
        },
        { merge: true }
      );
      return {
        id: ref.id,
        contact,
        createdAt: previous?.createdAt?.toMillis() ?? now.toMillis(),
        updatedAt: now.toMillis(),
      };
    });
  }
);
