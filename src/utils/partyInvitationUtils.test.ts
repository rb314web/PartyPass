import { isLegacyCompanionDocument } from './partyInvitationUtils';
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
