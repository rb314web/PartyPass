import { invitationSeats, type LegacyRow } from './legacyInvitations';

interface Person {
  firstName?: string;
  lastName?: string;
  dietaryRestrictions?: string;
}
interface InvitationMember extends Person {
  id: string;
  role: 'primary' | 'partner' | 'companion';
  firstName: string;
  lastName: string;
}
interface InvitationData extends LegacyRow {
  invitationKind?: string;
  rsvpDietaryRestrictions?: string;
  partyMembers?: InvitationMember[];
}

// Older invitations can have seats without a primary member or diet.
// On pairs the old RSVP text can refer to the whole group.
export function primaryMember(
  row: InvitationData,
  source: Person
): InvitationMember {
  const saved = row.partyMembers?.[0];
  const fallback =
    invitationSeats(row) > 1
      ? source.dietaryRestrictions
      : (row.rsvpDietaryRestrictions ?? source.dietaryRestrictions);
  return {
    ...saved,
    id: saved?.id?.trim()
      ? saved.id
      : row.partyMembers?.[1]?.id === 'primary'
        ? 'primary-1'
        : 'primary',
    role: 'primary',
    firstName: source.firstName ?? saved?.firstName ?? '',
    lastName: source.lastName ?? saved?.lastName ?? '',
    dietaryRestrictions: saved?.dietaryRestrictions ?? fallback ?? '',
  };
}

export function companionDetails(details: LegacyRow['plusOneDetails']) {
  return {
    firstName:
      typeof details?.firstName === 'string' ? details.firstName.trim() : '',
    lastName:
      typeof details?.lastName === 'string' ? details.lastName.trim() : '',
    dietaryRestrictions:
      typeof details?.dietaryRestrictions === 'string'
        ? details.dietaryRestrictions.trim()
        : '',
  };
}

// Old invitations can have a seat count and plusOneDetails without member IDs.
// Use the same invitation-local IDs in the preview, the form and the transaction.

export function invitationMembers(
  row: InvitationData,
  source: Person
): InvitationMember[] {
  const primary = primaryMember(row, source);
  if (invitationSeats(row) !== 2) return [primary];
  const saved = row.partyMembers?.[1];
  const fallback = companionDetails(row.plusOneDetails);
  const samePerson =
    (!saved?.firstName || saved.firstName.trim() === fallback.firstName) &&
    (!saved?.lastName || saved.lastName.trim() === fallback.lastName);
  return [
    primary,
    {
      ...saved,
      id:
        saved?.id?.trim() && saved.id !== primary.id
          ? saved.id
          : primary.id === 'companion'
            ? 'companion-1'
            : 'companion',
      role:
        saved?.role === 'partner' || row.invitationKind === 'couple'
          ? 'partner'
          : 'companion',
      firstName: saved?.firstName ?? (samePerson ? fallback.firstName : ''),
      lastName: saved?.lastName ?? (samePerson ? fallback.lastName : ''),
      dietaryRestrictions:
        saved?.dietaryRestrictions ??
        (samePerson ? fallback.dietaryRestrictions : ''),
    },
  ];
}
