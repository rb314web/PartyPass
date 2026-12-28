// Both the public form and the callable validate the submitted text.
export const RSVP_NAME_LIMIT = 100;
export const RSVP_TEXT_LIMIT = 2000;
export const RSVP_DIET_LIMIT = 500;

export function exceededRsvpLimit(response: {
  notes?: string;
  dietaryRestrictions?: string;
  groupDietary?: string;
  memberDietary?: Record<string, string>;
  attendingMemberIds?: string[];
  plusOne?: boolean;
  plusOneDetails?: {
    firstName?: string;
    lastName?: string;
    dietaryRestrictions?: string;
  };
}): number | undefined {
  const exceeds = (value: unknown, limit: number) =>
    typeof value === 'string' && value.trim().length > limit;
  if (
    response.plusOne &&
    [
      response.plusOneDetails?.firstName,
      response.plusOneDetails?.lastName,
    ].some(value => exceeds(value, RSVP_NAME_LIMIT))
  )
    return RSVP_NAME_LIMIT;
  if (
    [response.notes, response.dietaryRestrictions, response.groupDietary].some(
      value => exceeds(value, RSVP_TEXT_LIMIT)
    )
  )
    return RSVP_TEXT_LIMIT;
  if (
    (response.plusOne &&
      exceeds(response.plusOneDetails?.dietaryRestrictions, RSVP_DIET_LIMIT)) ||
    (Array.isArray(response.attendingMemberIds) &&
      response.attendingMemberIds.some(id =>
        exceeds(response.memberDietary?.[id], RSVP_DIET_LIMIT)
      ))
  )
    return RSVP_DIET_LIMIT;
  return undefined;
}
