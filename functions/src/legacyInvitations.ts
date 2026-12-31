// Shared by the organizer panel and Cloud Functions. Accept native dates
// and timestamps from either Firestore SDK without importing an SDK.
export function invitationDate(value: unknown): Date | undefined {
  const stamp = value as { toDate?: () => Date } | null;
  const date =
    value instanceof Date
      ? value
      : typeof stamp?.toDate === 'function'
        ? stamp.toDate()
        : undefined;
  return date instanceof Date && Number.isFinite(date.getTime())
    ? date
    : undefined;
}

interface Name {
  dietaryRestrictions?: string;
  firstName?: string;
  lastName?: string;
}
interface Party {
  invitedSeatCount?: number;
  partyMembers?: Name[];
  plusOneType?: string;
  plusOneDetails?: Name | null;
}

export function invitationSeats(row: Party): number {
  if (typeof row.invitedSeatCount === 'number' && row.invitedSeatCount > 0)
    return row.invitedSeatCount;
  if (
    (row.partyMembers?.length ?? 0) >= 2 ||
    row.plusOneType === 'withDetails' ||
    row.plusOneType === 'withoutDetails' ||
    (!row.plusOneType &&
      (row.plusOneDetails?.firstName || row.plusOneDetails?.lastName))
  )
    return 2;
  return 1;
}

export interface LegacyRow extends Party, Name {
  id?: string;
  eventId?: string;
  contactId?: string;
  invitedAt?: unknown;
  createdAt?: unknown;
  email?: string;
  phone?: string;
  phoneNumber?: string;
  partyVersion?: number;
  replyVersion?: number;
  checkedInCount?: number;
  respondedAt?: unknown;
  rsvpToken?: string;
  legacyCompanionOf?: string;
  ambiguousCompanion?: boolean;
  status?: string;
}

const time = (row: LegacyRow) =>
  (invitationDate(row.invitedAt) ?? invitationDate(row.createdAt))?.getTime();
const name = (row: Name) =>
  JSON.stringify([row.firstName?.trim() || '', row.lastName?.trim() || '']);

export function isLegacyCandidate(row: LegacyRow) {
  return !(
    row.legacyCompanionOf ||
    row.contactId ||
    row.partyMembers?.length ||
    row.invitedSeatCount ||
    invitationSeats(row) !== 1 ||
    row.phone?.trim() ||
    row.phoneNumber?.trim() ||
    row.email?.trim() ||
    row.rsvpToken ||
    !(row.firstName?.trim() || row.lastName?.trim())
  );
}

// A name/time match alone must never delete a record. Only pair unique,
// uncontactable legacy rows with exactly one matching invitation.
export function legacyLinks<T extends LegacyRow>(rows: T[]) {
  const linked = new Map<T, T>();
  const ambiguous = new Set<T>();
  const possible = new Map<T, T[]>();
  const mains = rows.filter(row => row.contactId && invitationSeats(row) === 2);
  for (const row of rows) {
    if (row.ambiguousCompanion) ambiguous.add(row);
    if (!isLegacyCandidate(row)) continue;
    const at = time(row);
    if (at === undefined) continue;
    const matches = mains.filter(main => {
      const partner = main.partyMembers?.[1] ?? main.plusOneDetails;
      const start = time(main);
      return (
        main.eventId === row.eventId &&
        partner &&
        name(partner) === name(row) &&
        start !== undefined &&
        Math.abs(start - at) < 5000
      );
    });
    // A reply or check-in cannot make another candidate a unique match.
    if (
      matches.length > 1 ||
      (matches.length &&
        (row.respondedAt ||
          row.checkedInCount ||
          (row.status && row.status !== 'pending')))
    )
      ambiguous.add(row);
    for (const main of matches) {
      const group = possible.get(main) ?? [];
      group.push(row);
      possible.set(main, group);
    }
  }
  // A repeated name within one pair can represent both a real guest
  // and a redundant copy of the partner. Never choose by document order.
  const repeated = new Map<T, T>();
  for (const [main, group] of possible) {
    if (group.length > 1 && group.every(row => !ambiguous.has(row))) {
      for (const row of group) repeated.set(row, main);
    }
    if (group.length === 1 && !ambiguous.has(group[0]))
      linked.set(group[0], main);
    else group.forEach(row => ambiguous.add(row));
  }
  return {
    linked,
    repeated,
    ambiguous,
    possible,
    conflicts: new Map<T, T>(),
    conflictSeats: 0,
  };
}

export function checkSeparateLinks<T extends LegacyRow>(
  rows: T[],
  links: ReturnType<typeof legacyLinks<T>>,
  guestCount: number,
  invited: Set<string>
) {
  const visibleSeats = rows.reduce(
    (sum, row) =>
      sum +
      (row.legacyCompanionOf || links.linked.has(row)
        ? 0
        : invitationSeats(row)),
    0
  );
  // Preserve separately invited guests first. Only unmatched seats beyond
  // those links justify exposing candidates without their own invitation.
  const unassigned = Number.isInteger(guestCount)
    ? guestCount - visibleSeats
    : 0;
  const separate = new Set(
    [...links.linked.keys()].filter(row => row.id && invited.has(row.id))
  );
  // A repeated group can contain at most one duplicate of its partner.
  // Include separately linked contenders from other pairs in the decision:
  // counting every repeated row first could silently disable a valid link.
  const repeatedPairs = new Set(links.repeated.values()).size;
  if (
    Number.isInteger(guestCount) &&
    repeatedPairs > 0 &&
    unassigned >= -repeatedPairs &&
    unassigned < separate.size
  ) {
    for (const [row, main] of links.repeated) links.conflicts.set(row, main);
    for (const [row, main] of links.linked) {
      if (!separate.has(row)) continue;
      links.conflicts.set(row, main);
      links.linked.delete(row);
      links.ambiguous.add(row);
    }
    links.conflictSeats = links.repeated.size + unassigned;
    return;
  }
  if (Number.isInteger(guestCount) && unassigned <= 0) return;
  // More equally plausible candidates than seats requires an explicit choice.
  // Never pick a winner by document order or by which link is opened first.
  const preferTokens = unassigned <= separate.size;
  const remaining = preferTokens ? unassigned : unassigned - separate.size;
  const candidates = preferTokens
    ? separate.size
    : links.linked.size - separate.size;
  for (const [row, main] of links.linked) {
    if (!separate.has(row) && preferTokens) continue;
    if (
      remaining > 0 &&
      candidates > remaining &&
      separate.has(row) === preferTokens
    ) {
      links.conflicts.set(row, main);
      links.conflictSeats = remaining;
    }
    links.linked.delete(row);
    links.ambiguous.add(row);
  }
}

interface LinkDocument {
  id: string;
  get(field: string): unknown;
}

// Both Firestore SDKs produce the same revision even if the query order differs.
// Only a digest leaves this function. Token values must not enter the UI state.
export async function conflictRevision<T extends LegacyRow>(
  conflicts: Map<T, T>,
  seats: number,
  tokens: readonly LinkDocument[]
): Promise<string> {
  const ids = new Set<string>();
  const entries = [...conflicts]
    .map(([guest, main]) => {
      if (guest.id) ids.add(guest.id);
      return JSON.stringify([
        guest.id,
        name(guest),
        time(guest),
        guest.partyVersion ?? 0,
        guest.replyVersion ?? 0,
        main.id,
        main.contactId,
        time(main),
        main.partyVersion ?? 0,
        name(main.partyMembers?.[0] ?? main),
        name(main.partyMembers?.[1] ?? main.plusOneDetails ?? {}),
      ]);
    })
    .sort();
  const links: string[] = [];
  for (const token of tokens) {
    const id = token.get('eventGuestId') || token.get('guestId');
    if (typeof id !== 'string' || !ids.has(id)) continue;
    links.push(
      JSON.stringify([
        id,
        token.id,
        token.get('token'),
        invitationDate(token.get('createdAt'))?.getTime(),
        invitationDate(token.get('expiresAt'))?.getTime(),
      ])
    );
  }
  const bytes = new TextEncoder().encode(
    JSON.stringify([seats, entries, links.sort()])
  );
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}
