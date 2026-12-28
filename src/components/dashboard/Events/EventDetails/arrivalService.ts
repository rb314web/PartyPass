import {
  EventGuestService,
  hiddenGuestSelection,
} from '../../../../services/firebase/eventGuestService';
import {
  collection,
  doc,
  getDocsFromServer,
  limit,
  onSnapshot,
  type QuerySnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../../../../config/firestore';
import { COLLECTIONS } from '../../../../types/firebase';
import { getInvitedSeatCount } from '../../../../utils/partyInvitationUtils';
import { NewRSVPService } from '../../../../services/firebase/newRSVPService';

export function watchArrivals(
  eventId: string,
  receive: (
    guests: Awaited<ReturnType<typeof EventGuestService.getEventGuests>>
  ) => void,
  failed: () => void
) {
  const contacts = new Map<string, Record<string, unknown>>();
  const versions = new Map<string, string>();
  let pending: QuerySnapshot | undefined;
  let active = true;
  let loading = false;
  async function flush() {
    if (loading) return;
    loading = true;
    try {
      while (active && pending) {
        const current = pending;
        pending = undefined;
        for (const row of current.docs ?? []) {
          const id = row.get('contactId');
          if (!id) continue;
          const version = row.id + ':' + (row.get('partyVersion') ?? 0);
          if (versions.get(id) !== version) contacts.delete(id);
          versions.set(id, version);
        }
        const guests = await EventGuestService.fromGuestSnapshot(
          current,
          contacts
        );
        if (active && !pending) receive(guests);
      }
    } catch {
      if (active) failed();
    } finally {
      loading = false;
      if (active && pending) void flush();
    }
  }
  const stop = onSnapshot(
    query(collection(db, COLLECTIONS.GUESTS), where('eventId', '==', eventId)),
    snapshot => {
      pending = snapshot;
      void flush();
    },
    () => {
      active = false;
      failed();
    }
  );
  return () => {
    active = false;
    stop();
  };
}

// The organizer matches an invitation, even after replies close. Never navigate to scanned URLs.
export async function identifyInvitation(eventId: string, value: string) {
  const url = new URL(value.trim());
  const token = url.pathname.split('/').pop();
  if (
    !token ||
    !/^[a-zA-Z0-9_-]{1,160}$/.test(token) ||
    url.username ||
    url.password
  )
    return null;
  const expected = new URL(NewRSVPService.generateRSVPUrl(token));
  if (url.origin !== expected.origin || url.pathname !== expected.pathname)
    return null;
  const matches = await getDocsFromServer(
    query(
      collection(db, 'rsvpTokens'),
      where('eventId', '==', eventId),
      where('token', '==', token),
      limit(2)
    )
  );
  if (matches.size !== 1) return null;
  const row = matches.docs[0].data();
  return (row.eventGuestId || row.guestId) as string | undefined;
}

export async function saveArrival(
  eventId: string,
  guestId: string,
  previous: number,
  count: number,
  partyVersion: number
) {
  const ref = doc(db, COLLECTIONS.GUESTS, guestId);
  return runTransaction(db, async tx => {
    const event = await tx.get(doc(db, COLLECTIONS.EVENTS, eventId));
    const row = await tx.get(ref);
    if (
      !event.exists() ||
      event.get('status') === 'cancelled' ||
      !row.exists() ||
      row.get('eventId') !== eventId ||
      (await hiddenGuestSelection(row.data(), guestId))
    )
      return false;
    if (
      (row.get('partyVersion') ?? 0) !== partyVersion ||
      (row.get('checkedInCount') ?? 0) !== previous ||
      !Number.isInteger(count) ||
      count < 0 ||
      count > getInvitedSeatCount(row.data())
    )
      return false;
    tx.update(ref, {
      checkedInCount: count,
      checkInUpdatedAt: serverTimestamp(),
    });
    return true;
  });
}
