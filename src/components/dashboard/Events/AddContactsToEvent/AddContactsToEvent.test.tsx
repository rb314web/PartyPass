import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AddContactsToEvent from './AddContactsToEvent';

const api = vi.hoisted(() => ({ all: vi.fn(), add: vi.fn(), guests: vi.fn() }));
vi.mock('../../../../hooks/useAuth', () => {
  const user = { id: 'u' };
  return { useAuth: () => ({ user }) };
});
vi.mock('../../../../services/firebase/contactService', () => ({
  ContactService: { getAllContacts: api.all },
}));
vi.mock('../../../../services/firebase/eventGuestService', () => ({
  EventGuestService: { addContactToEvent: api.add, getEventGuests: api.guests },
}));

const people = ['Adam', 'Basia', 'Celina'].map(firstName => ({
  id: firstName,
  firstName,
  lastName: 'Nowak',
  email: firstName + '@example.test',
}));
const onClose = vi.fn();
const onAdded = vi.fn();
async function show(props = {}) {
  render(
    <AddContactsToEvent
      open
      eventId="e"
      eventTitle="Test"
      allowPlusOne
      freeSeats={10}
      onClose={onClose}
      onContactsAdded={onAdded}
      {...props}
    />
  );
  await screen.findByText('Adam Nowak');
}
const box = (index: number) =>
  screen.getAllByRole('checkbox')[index] as HTMLInputElement;
const search = (value: string) =>
  fireEvent.change(screen.getByLabelText('Szukaj kontaktów'), {
    target: { value },
  });

beforeEach(() => {
  vi.clearAllMocks();
  api.all.mockResolvedValue(people);
  api.guests.mockResolvedValue([]);
  api.add.mockResolvedValue({});
});

it('keeps earlier selections when selecting search results', async () => {
  await show();
  fireEvent.click(box(0));
  fireEvent.click(screen.getByLabelText('Z żoną/mężem'));
  search('Basia');
  fireEvent.click(screen.getByText('Zaznacz widoczne'));
  search('');
  expect(box(0).checked).toBe(true);
  expect(screen.getAllByLabelText('Z żoną/mężem')[0]).toBeChecked();
  expect(screen.getByText('Wybrano: 2 z 3')).toBeInTheDocument();
});

it('adds the remaining people and retries only the failed one', async () => {
  api.add.mockImplementation(async (_event, id) => {
    if (id === 'Basia') throw new Error('Brak miejsc.');
  });
  await show();
  fireEvent.click(screen.getByText('Zaznacz wszystkie'));
  fireEvent.click(screen.getByText('Dodaj 3 kontakty'));
  await screen.findByText('Dodano: 2. Nie dodano: Basia Nowak: Brak miejsc.');
  expect(onAdded).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  api.add.mockClear().mockResolvedValue({});
  fireEvent.click(screen.getByText('Dodaj 1 kontakt'));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(api.add.mock.calls.map(call => call[1])).toEqual(['Basia']);
});

it('blocks companions and missing seats before writing', async () => {
  await show({ allowPlusOne: false, freeSeats: 1 });
  fireEvent.click(box(0));
  expect(screen.getByLabelText(/Z osobą towarzyszącą/)).toBeDisabled();
  fireEvent.click(box(1));
  fireEvent.click(screen.getByText('Dodaj 2 kontakty'));
  await screen.findByText(/Potrzebne miejsca: 2, wolne: 1/);
  expect(api.add).not.toHaveBeenCalled();
});

it('closes with Escape', async () => {
  await show();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});
