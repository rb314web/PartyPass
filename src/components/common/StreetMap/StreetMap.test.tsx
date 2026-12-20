import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Event } from '../../../types';
import EventsMap from '../../dashboard/EventsMap/EventsMap';

const event = {
  id: 'one',
  title: 'Warsztaty',
  location: 'Plac Zamkowy, Warszawa',
  latitude: 52.247,
  longitude: 21.014,
} as Event;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps the address and event link available when OSM returns a 403 image', async () => {
  const blob = vi.fn();
  const request = vi.fn().mockResolvedValue({ ok: false, status: 403, blob });
  vi.stubGlobal('fetch', request);
  render(
    <MemoryRouter>
      <EventsMap events={[event]} />
    </MemoryRouter>
  );

  const retry = await screen.findByRole('button', {
    name: 'Wczytaj mapę ponownie',
  });
  expect(request).toHaveBeenCalledWith(
    expect.stringMatching(
      /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/
    ),
    expect.objectContaining({
      referrerPolicy: 'strict-origin',
      credentials: 'omit',
    })
  );
  expect(blob).not.toHaveBeenCalled();
  expect(
    screen.getByRole('link', { name: /Warsztaty Plac Zamkowy, Warszawa/ })
  ).toHaveAttribute('href', '/dashboard/events/one');

  const count = request.mock.calls.length;
  fireEvent.click(retry);
  await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(count));
  expect(
    await screen.findByText('Mapa jest chwilowo niedostępna.')
  ).toBeInTheDocument();
});

it('does not request tiles when there is no location to show', () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  render(
    <MemoryRouter>
      <EventsMap events={[]} />
    </MemoryRouter>
  );
  expect(screen.getByText('Brak wydarzeń z lokalizacją')).toBeInTheDocument();
  expect(request).not.toHaveBeenCalled();
});

it('explains how to restore events hidden by a period filter', () => {
  render(
    <MemoryRouter>
      <EventsMap events={[]} filtered />
    </MemoryRouter>
  );
  expect(screen.getByRole('status')).toHaveTextContent('Wybierz dłuższy okres');
});
