import { HttpsError } from 'firebase-functions/v1/https';
import { FieldValue } from 'firebase-admin/firestore';
import {
  checkSeparateLinks,
  conflictRevision,
  type LegacyRow,
  invitationSeats,
  isLegacyCandidate,
  legacyLinks,
} from './legacyInvitations';

type Row = LegacyRow &
  FirebaseFirestore.DocumentData & {
    id: string;
    ref: FirebaseFirestore.DocumentReference;
  };
type Tokens = FirebaseFirestore.QuerySnapshot;

export function guestRows(snapshot: FirebaseFirestore.QuerySnapshot): Row[] {
  return snapshot.docs.map(doc => ({
    ...doc.data(),
    id: doc.id,
    ref: doc.ref,
  }));
}

const target = (token: FirebaseFirestore.QueryDocumentSnapshot) =>
  token.get('eventGuestId') || token.get('guestId');

export function resolveLinks(rows: Row[], tokens: Tokens, guestCount: number) {
  const links = legacyLinks(rows);
  checkSeparateLinks(rows, links, guestCount, new Set(tokens.docs.map(target)));
  return links;
}

export function requireResolved(): never {
  throw new HttpsError(
    'failed-precondition',
    'W szczegółach wydarzenia wskaż, które wpisy są osobnymi zaproszeniami.'
  );
}
export async function hiddenCompanion(
  tx: FirebaseFirestore.Transaction,
  guest: FirebaseFirestore.DocumentSnapshot,
  guestCount: number
) {
  if (guest.get('legacyCompanionOf')) return true;
  if (
    guest.get('contactId') ||
    guest.get('invitedSeatCount') ||
    guest.get('partyMembers')?.length ||
    guest.get('ambiguousCompanion')
  )
    return false;
  const rows = guestRows(
    await tx.get(guest.ref.parent.where('eventId', '==', guest.get('eventId')))
  );
  const tokens = await tx.get(
    guest.ref.firestore
      .collection('rsvpTokens')
      .where('eventId', '==', guest.get('eventId'))
  );
  const links = resolveLinks(rows, tokens, guestCount);
  return rows.some(
    row =>
      row.id === guest.id && (links.linked.has(row) || links.conflicts.has(row))
  );
}

export async function preserveCompanions(
  tx: FirebaseFirestore.Transaction,
  changed: FirebaseFirestore.DocumentSnapshot[],
  options: {
    tokens?: Tokens;
    replying?: boolean;
    nextPartner?: LegacyRow['plusOneDetails'];
    newInvitation?: Row;
  } = {}
) {
  const {
    tokens: existingTokens,
    replying,
    nextPartner,
    newInvitation,
  } = options;
  const relevant = changed.filter(doc =>
    doc.get('contactId')
      ? !!nextPartner || (!replying && invitationSeats(doc.data() ?? {}) === 2)
      : !doc.get('invitedSeatCount') && !doc.get('partyMembers')?.length
  );
  const ids = new Set(relevant.map(doc => doc.id));
  const events = new Map(
    relevant.map(doc => [doc.get('eventId'), doc.ref.parent])
  );
  if (newInvitation)
    events.set(newInvitation.eventId, newInvitation.ref.parent);
  const updates = await Promise.all(
    [...events].map(async ([eventId, collection]) => {
      const db = collection.firestore;
      const rows = guestRows(
        await tx.get(collection.where('eventId', '==', eventId))
      );
      if (!rows.some(isLegacyCandidate)) return null;
      const tokens =
        existingTokens ??
        (await tx.get(
          db.collection('rsvpTokens').where('eventId', '==', eventId)
        ));
      const event = await tx.get(db.collection('events').doc(eventId));
      const { linked, possible, conflicts } = resolveLinks(
        rows,
        tokens,
        event.get('guestCount')
      );
      const affected = new Set<Row>();
      for (const [main, candidates] of possible) {
        if (!ids.has(main.id) && !candidates.some(row => ids.has(row.id)))
          continue;
        for (const extra of candidates) affected.add(extra);
      }
      // A new partner cannot retroactively own an existing invitation.
      // Compare against the old list before the new name changes the matches.
      const newlyAmbiguous = new Set<Row>();
      const current = nextPartner
        ? rows.find(row => ids.has(row.id) && row.contactId)
        : undefined;
      const updated: Row | undefined =
        newInvitation ??
        (current && nextPartner
          ? {
              ...current,
              invitedSeatCount: 2,
              partyMembers: [{}, nextPartner],
            }
          : undefined);
      if (updated) {
        const future = legacyLinks([
          ...rows.filter(row => row !== current),
          updated,
        ]);
        for (const candidate of future.possible.get(updated) ?? []) {
          // Freeze an existing match before a second pair can claim it.
          if (linked.has(candidate)) affected.add(candidate);
          else if (!candidate.ambiguousCompanion) newlyAmbiguous.add(candidate);
        }
      }
      for (const candidate of conflicts.keys()) {
        if (affected.has(candidate) || newlyAmbiguous.has(candidate))
          requireResolved();
      }
      return { linked, affected, tokens, newlyAmbiguous };
    })
  );
  // Finish all reads across events before queuing writes.
  for (const update of updates) {
    if (!update) continue;
    const { linked, affected, tokens, newlyAmbiguous } = update;
    for (const row of newlyAmbiguous) {
      // Require a fresh selection before editing or checking in a flagged guest.
      tx.update(row.ref, {
        ambiguousCompanion: true,
        partyVersion: FieldValue.increment(1),
      });
    }
    const revoke = new Set<string>();
    for (const extra of affected) {
      const main = linked.get(extra);
      if (main) {
        if (ids.has(extra.id)) return false;
        tx.update(extra.ref, { legacyCompanionOf: main.id });
        revoke.add(extra.id);
      } else if (
        !newlyAmbiguous.has(extra) &&
        (replying || !ids.has(extra.id))
      ) {
        tx.update(extra.ref, { ambiguousCompanion: true });
      }
    }
    for (const token of tokens.docs)
      if (revoke.has(target(token))) tx.delete(token.ref);
  }
  return true;
}

export async function resolveGuestConflict(
  tx: FirebaseFirestore.Transaction,
  event: FirebaseFirestore.DocumentReference,
  guestCount: number,
  input: FirebaseFirestore.DocumentData
) {
  const db = event.firestore;
  const rows = guestRows(
    await tx.get(db.collection('guests').where('eventId', '==', event.id))
  );
  const tokens = await tx.get(
    db.collection('rsvpTokens').where('eventId', '==', event.id)
  );
  const { conflicts, conflictSeats } = resolveLinks(rows, tokens, guestCount);
  const expected = [...conflicts]
    .map(([guest, main]) => [guest.id, main.id])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const keep = new Set<string>(Array.isArray(input.keep) ? input.keep : []);
  if (
    !conflictSeats ||
    keep.size !== conflictSeats ||
    input.keep.length !== keep.size ||
    input.revision !==
      (await conflictRevision(conflicts, conflictSeats, tokens.docs)) ||
    JSON.stringify(expected) !== JSON.stringify(input.matches) ||
    [...keep].some(id => !expected.some(([candidate]) => candidate === id))
  ) {
    throw new HttpsError(
      'aborted',
      'Lista lub liczba miejsc zmieniła się. Odśwież wydarzenie.'
    );
  }
  const hiddenParents = new Set<string>();
  for (const [guest, main] of conflicts) {
    if (keep.has(guest.id)) continue;
    if (hiddenParents.has(main.id))
      throw new HttpsError(
        'invalid-argument',
        'Do jednej pary można przypisać tylko jeden powtórzony wpis.'
      );
    hiddenParents.add(main.id);
  }
  const revoke = new Set<string>();
  for (const [guest, main] of conflicts) {
    if (!keep.has(guest.id)) revoke.add(guest.id);
    tx.update(guest.ref, {
      ...(keep.has(guest.id)
        ? { invitedSeatCount: 1 }
        : { legacyCompanionOf: main.id }),
      partyVersion: FieldValue.increment(1),
    });
  }
  for (const token of tokens.docs)
    if (revoke.has(target(token))) tx.delete(token.ref);
  return { id: event.id };
}
