import {
  collection,
  doc,
  getDocsFromServer,
  limit,
  onSnapshot,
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
  receive: (counts: Map<string, number>) => void,
  failed: () => void
) {
  return onSnapshot(
    query(collection(db, COLLECTIONS.GUESTS), where('eventId', '==', eventId)),
    snapshot => {
      receive(
        new Map(
          snapshot.docs.map(row => [row.id, row.get('checkedInCount') ?? 0])
        )
      );
    },
    failed
  );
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
  count: number
) {
  const ref = doc(db, COLLECTIONS.GUESTS, guestId);
  return runTransaction(db, async tx => {
    const event = await tx.get(doc(db, COLLECTIONS.EVENTS, eventId));
    const row = await tx.get(ref);
    if (
      !event.exists() ||
      event.get('status') === 'cancelled' ||
      !row.exists() ||
      row.get('eventId') !== eventId
    )
      return false;
    if (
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
