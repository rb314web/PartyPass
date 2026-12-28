import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { eventCommand } from '../../../../services/firebase/eventCommand';
import type { EventGuest } from '../../../../types';
import InvitationConflict from './InvitationConflict';
import { aggregateRsvpCountsFromGuests } from '../../../../utils/partyInvitationUtils';

vi.mock('../../../../services/firebase/eventCommand', () => ({
  eventCommand: vi.fn(),
}));

it('counts the disputed seat once and requires an explicit selection', async () => {
  const user = userEvent.setup();
  const refresh = vi.fn().mockResolvedValue(undefined);
  const guests = ['Jan', 'Adam'].flatMap((firstName, i) => [
    {
      id: 'main' + i,
      eventId: 'event',
      firstName: 'Ala',
      lastName: 'Test',
      invitedSeatCount: 2,
      status: 'pending',
      invitedAt: new Date(),
    },
    {
      id: 'extra' + i,
      eventId: 'event',
      firstName,
      lastName: 'Test',
      status: 'pending',
      invitedAt: new Date(),
      invitationConflict: { mainId: 'main' + i, seats: 1 },
    },
  ]) as EventGuest[];
  expect(aggregateRsvpCountsFromGuests(guests)).toMatchObject({
    guestCount: 5,
    pendingCount: 5,
  });
  render(<InvitationConflict guests={guests} refresh={refresh} />);
  await user.click(screen.getByText('Sprawdź zaproszenia'));
  const confirm = screen.getByText('Zatwierdź wybór');
  expect(confirm).toBeDisabled();
  await user.click(screen.getByRole('checkbox', { name: /Adam Test/ }));
  expect(screen.getByRole('checkbox', { name: /Jan Test/ })).toBeDisabled();
  await user.click(confirm);
  expect(eventCommand).toHaveBeenCalledWith('resolveGuestConflict', {
    eventId: 'event',
    matches: [
      ['extra0', 'main0'],
      ['extra1', 'main1'],
    ],
    keep: ['extra1'],
  });
  expect(refresh).toHaveBeenCalledTimes(1);
});
