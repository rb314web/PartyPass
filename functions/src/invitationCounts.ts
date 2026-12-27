type GuestStatus = 'pending' | 'accepted' | 'declined' | 'maybe';
export interface InvitationCountState {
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
    data.plusOneType === 'withoutDetails' ||
    (!data.plusOneType &&
      (data.plusOneDetails?.firstName || data.plusOneDetails?.lastName))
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
