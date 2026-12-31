import {
  formatRsvpParticipants,
  isLegacyCompanionDocument,
} from './partyInvitationUtils';
import type { EventGuest } from '../types';

it('keeps independent guests added at the same time as a couple', () => {
  const invitedAt = new Date();
  const partner = { firstName: 'Jan', lastName: 'Test', invitedAt };
  const main: Partial<EventGuest> = {
    contactId: 'id',
    invitedAt,
    invitedSeatCount: 2,
    plusOneDetails: { firstName: 'Jan', lastName: 'Test' },
  };
  expect(isLegacyCompanionDocument(partner, [main])).toBe(true);
  expect(
    isLegacyCompanionDocument({ ...partner, firstName: 'Ewa' }, [main])
  ).toBe(false);
  expect(
    isLegacyCompanionDocument({ ...partner, email: 'jan@example.org' }, [main])
  ).toBe(false);
  expect(
    isLegacyCompanionDocument({ ...partner, invitedSeatCount: 1 }, [main])
  ).toBe(false);
});

describe('formatRsvpParticipants', () => {
  const pair: Partial<EventGuest> = {
    firstName: 'Ala',
    lastName: 'Test',
    invitedSeatCount: 2,
    plusOneDetails: { firstName: 'Jan', lastName: 'Test' },
    status: 'accepted',
    attendingCount: 1,
  };

  it('does not guess which person replied when the selection is missing or stale', () => {
    for (const attendingMemberIds of [[], ['old'], ['primary', 'companion']]) {
      expect(formatRsvpParticipants({ ...pair, attendingMemberIds })).toBe(
        '1 z 2 osób · nie wskazano której'
      );
    }
  });

  it('shows the selected person for tentative replies and both names for a full reply', () => {
    expect(
      formatRsvpParticipants({
        ...pair,
        status: 'maybe',
        attendingMemberIds: ['primary'],
      })
    ).toBe('Ala Test');
    expect(formatRsvpParticipants({ ...pair, attendingCount: 2 })).toBe(
      'Ala Test, Jan Test'
    );
  });

  it('ignores stale attendance data after a decline or reset', () => {
    for (const status of ['pending', 'declined'] as const) {
      expect(
        formatRsvpParticipants({
          ...pair,
          status,
          attendingMemberIds: ['primary'],
        })
      ).toBe('');
    }
  });
});
