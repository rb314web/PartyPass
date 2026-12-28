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
  for (const [main, group] of possible) {
    if (group.length === 1 && !ambiguous.has(group[0]))
      linked.set(group[0], main);
    else group.forEach(row => ambiguous.add(row));
  }
  return {
    linked,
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
  if (Number.isInteger(guestCount) && unassigned <= 0) return;
  const separate = new Set(
    [...links.linked.keys()].filter(row => row.id && invited.has(row.id))
  );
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
