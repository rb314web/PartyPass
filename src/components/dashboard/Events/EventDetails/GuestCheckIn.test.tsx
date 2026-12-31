import React, { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Contact, Event, EventGuest } from '../../../../types';
import GuestCheckIn from './GuestCheckIn';

const mock = vi.hoisted(() => ({
  stop: vi.fn(),
  event: vi.fn<(value: object) => void>(),
  guests: vi.fn<(value: object) => void>(),
  update: vi.fn(),
  count: 2,
  version: 0,
}));
vi.mock('../../../../config/firestore', () => ({ db: {} }));
vi.mock('../../../../services/firebase/newRSVPService', () => ({
  NewRSVPService: {},
}));
vi.mock('../../../../services/firebase/eventGuestService', () => ({
  hiddenGuestSelection: async () => false,
  EventGuestService: {
    fromGuestSnapshot: async () => [
      {
        id: 'a',
        status: 'accepted',
        checkedInCount: 1,
        invitedSeatCount: 2,
        firstName: 'Anna',
        lastName: 'Test',
        contact: {
          firstName: 'Anna',
          lastName: 'Test',
          email: 'anna@example.test',
        },
      },
    ],
  },
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  where: vi.fn(),
  query: vi.fn(),
  doc: () => 'event',
  onSnapshot: (_query: unknown, next: (value: object) => void) => {
    if (_query === 'event') mock.event.mockImplementation(next);
    else mock.guests.mockImplementation(next);
    next(
      _query === 'event'
        ? {
            exists: () => true,
            data: () => ({ status: 'active' }),
            get: () => undefined,
          }
        : { docs: [] }
    );
    return mock.stop;
  },
  runTransaction: (_db: unknown, run: (tx: object) => Promise<boolean>) =>
    run({
      get: async () => ({
        exists: () => true,
        data: () => ({
          eventId: 'event',
          invitedSeatCount: 2,
          partyVersion: mock.version,
          checkedInCount: mock.count,
        }),
        get: (key: string) =>
          key === 'eventId'
            ? 'event'
            : key === 'checkedInCount'
              ? mock.count
              : key === 'partyVersion'
                ? mock.version
                : undefined,
      }),
      update: mock.update,
    }),
}));
function Entry() {
  const [guests, setGuests] = useState<(EventGuest & { contact: Contact })[]>(
    []
  );
  return (
    <GuestCheckIn
      event={{ id: 'event', title: 'Test' } as Event}
      guests={guests}
      onGuests={setGuests}
      onClose={vi.fn()}
    />
  );
}
it('shows live RSVP and rejects an outdated entry count without overwriting it', async () => {
  const user = userEvent.setup();
  const view = render(<Entry />);
  expect(await screen.findByText('anna@example.test')).toBeVisible();
  expect(screen.getByText(/Potwierdził/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: '2 osoby' }));
  expect(await screen.findByText(/Lista się zmieniła/)).toBeVisible();
  expect(mock.update).not.toHaveBeenCalled();
  view.unmount();
  expect(mock.stop).toHaveBeenCalledTimes(2);
});

it('rejects a stale party at the same arrival count', async () => {
  const user = userEvent.setup();
  mock.count = 1;
  mock.version = 2;
  const view = render(<Entry />);
  await user.click(await screen.findByRole('button', { name: '2 osoby' }));
  expect(await screen.findByText(/Lista się zmieniła/)).toBeVisible();
  expect(mock.update).not.toHaveBeenCalled();
  view.unmount();
  mock.count = 2;
  mock.version = 0;
});

it('blocks check-in after event removal even if a guest snapshot arrives later', async () => {
  render(<Entry />);
  expect(await screen.findByText('anna@example.test')).toBeVisible();
  await act(async () => {
    mock.event({ exists: () => false });
    mock.guests({ docs: [] });
  });
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Nie można odświeżyć listy'
  );
  expect(screen.queryByRole('button', { name: '2 osoby' })).toBeNull();
});

it('keeps check-in suspended across guest updates until the event resumes', async () => {
  render(<Entry />);
  expect(await screen.findByText('anna@example.test')).toBeVisible();
  const event = (status: string) => ({
    data: () => ({ status }),
    exists: () => true,
    get: (field: string) => (field === 'status' ? status : 2),
  });
  await act(async () => {
    mock.event(event('cancelled'));
    mock.guests({ docs: [] });
  });
  expect(screen.getByRole('alert')).toHaveTextContent('Wydarzenie anulowane');
  expect(screen.queryByRole('button', { name: 'Skanuj QR' })).toBeNull();
  act(() => mock.event(event('active')));
  expect(
    await screen.findByRole('button', { name: 'Skanuj QR' })
  ).toBeEnabled();
});
