import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Event } from '../../../types';
import CompactCalendar from './CompactCalendar';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 10));
});

afterEach(() => vi.useRealTimers());

function showCalendar(events: Event[] = [], excludeEventId?: string) {
  render(
    <MemoryRouter>
      <CompactCalendar events={events} excludeEventId={excludeEventId} />
    </MemoryRouter>
  );
}

it('starts each week on Monday and returns to today across a year boundary', () => {
  showCalendar();
  const firstWeek = screen.getAllByRole('row')[1];
  expect(
    within(firstWeek)
      .getAllByRole('cell', { hidden: true })
      .map(cell => cell.textContent)
  ).toEqual(['30', '1', '2', '3', '4', '5', '6']);
  expect(screen.getAllByRole('cell')).toHaveLength(31);
  expect(screen.getByRole('cell', { current: 'date' })).toHaveTextContent('20');
  fireEvent.click(screen.getByRole('button', { name: 'Następny miesiąc' }));
  expect(screen.getByRole('table')).toHaveAccessibleName('styczeń 2027');
  expect(screen.queryByRole('cell', { current: 'date' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Dzisiaj' }));
  expect(screen.getByRole('table')).toHaveAccessibleName('grudzień 2026');
  expect(screen.getByRole('cell', { current: 'date' })).toHaveTextContent('20');
});

it('links the featured event from its date without repeating it on the upcoming list', () => {
  const event = {
    id: 'birthday',
    title: 'Urodziny',
    date: new Date(2026, 11, 20, 18),
  } as Event;
  showCalendar([event], event.id);
  expect(
    screen.getByRole('link', { name: /20 grudnia 2026, Urodziny/ })
  ).toHaveAttribute('href', '/dashboard/events/birthday');
  expect(screen.getByText('Brak nadchodzących wydarzeń')).toBeInTheDocument();
});

it('shows all events on the day in local time order and closes the list with Escape', () => {
  showCalendar([
    {
      id: 'b',
      title: 'Kolacja',
      date: new Date(2026, 11, 21, 19, 30),
    } as Event,
    { id: 'a', title: 'Warsztaty', date: new Date(2026, 11, 21, 9) } as Event,
  ]);
  const grid = within(screen.getByRole('table'));
  const button = grid.getByRole('button', {
    name: '21 grudnia 2026, 2 wydarzenia',
  });
  fireEvent.click(button);
  const links = grid.getAllByRole('link');
  expect(links).toHaveLength(2);
  expect(links[0]).toHaveAccessibleName(/Warsztaty 09:00/);
  expect(links[1]).toHaveAccessibleName(/Kolacja 19:30/);
  expect(links[1]).toHaveAttribute('href', '/dashboard/events/b');
  links[1].focus();
  fireEvent.keyDown(links[1], { key: 'Escape' });
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(grid.queryByRole('link')).toBeNull();
});
