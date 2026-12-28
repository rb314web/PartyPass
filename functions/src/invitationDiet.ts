interface DietMember {
  id: string;
  firstName?: string;
  lastName?: string;
  dietaryRestrictions?: string;
}

// Older forms copied the primary contact's diet into the group field.
export function groupDiet(
  row: {
    groupDietary?: string;
    rsvpDietaryRestrictions?: string;
    partyMembers?: DietMember[];
  },
  contactDiet?: string
): string {
  if (typeof row.groupDietary === 'string') return row.groupDietary;
  const legacy = row.rsvpDietaryRestrictions?.trim() || '';
  return legacy === contactDiet?.trim() ||
    legacy === row.partyMembers?.[0]?.dietaryRestrictions?.trim()
    ? ''
    : legacy;
}

export function invitationDiet(row: {
  groupDietary?: string;
  status?: string;
  rsvpDietaryRestrictions?: string;
  attendingCount?: number;
  attendingMemberIds?: string[];
  partyMembers?: DietMember[];
}): string {
  if (row.status === 'declined' || row.status === 'pending') return '';
  const general = row.rsvpDietaryRestrictions?.trim() || '';
  const members = row.partyMembers ?? [];
  if (members.length < 2) return general;
  const shared = groupDiet(row);
  if (!row.attendingMemberIds?.length && row.attendingCount === 1) return shared;
  const lines = shared ? [shared] : [];
  members.forEach((member, index) => {
    if (
      row.attendingMemberIds?.length &&
      !row.attendingMemberIds.includes(member.id)
    )
      return;
    const diet = member.dietaryRestrictions?.trim();
    if (!diet) return;
    const name =
      [member.firstName, member.lastName].filter(Boolean).join(' ') ||
      (index ? 'Osoba towarzysząca' : 'Gość');
    lines.push(name + ' — ' + diet);
  });
  return lines.join(' · ');
}
