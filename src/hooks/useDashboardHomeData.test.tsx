import type { PropsWithChildren } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getDocs } from 'firebase/firestore';
import { EventService } from '../services/firebase/eventService';
import type { Event } from '../types';
import { useDashboardHomeData } from './useDashboardHomeData';

vi.mock('../config/firebase', () => ({ auth: {} }));
vi.mock('../config/firestore', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  getDocs: vi.fn(),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
}));
vi.mock('../services/firebase/contactService', () => ({
  ContactService: { getContactCount: vi.fn(async () => 0) },
}));
vi.mock('../services/firebase/eventCommand', () => ({
  eventCommand: vi.fn(),
  refreshDashboard: vi.fn(),
}));
vi.mock('../services/notificationService', () => ({ notificationService: {} }));
vi.mock('../services/searchService', () => ({
  default: { clearCache: vi.fn() },
}));

function dashboard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  vi.spyOn(EventService, 'getRecentActivities').mockResolvedValue([]);
  return renderHook(() => useDashboardHomeData('owner'), {
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

function eventRecords(count: number) {
  const now = Date.now();
  const docs = Array.from({ length: count }, (_, index) => ({
    id: String(index + 1),
    data: () => ({
      title: 'Spotkanie',
      location: 'Poznań',
      status: 'active',
      date: { toDate: () => new Date(now + (count - index) * 86400000) },
      createdAt: { toDate: () => new Date(now - index * 86400000) },
      guestCount: 2,
      pendingCount: 2,
    }),
  }));
  return { docs } as unknown as Awaited<ReturnType<typeof getDocs>>;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it.each([11, 51])(
  'includes all %i events and orders the nearest before truncating',
  async count => {
    vi.mocked(getDocs).mockResolvedValueOnce(eventRecords(count));
    const { result } = dashboard();
    await waitFor(() => expect(result.current.isInitialLoading).toBe(false));
    expect(result.current.calendarEvents).toHaveLength(count);
    expect(result.current.mapEvents).toHaveLength(count);
    expect(result.current.upcomingEvents.map(e => e.id)).toEqual(
      Array.from({ length: 5 }, (_, i) => String(count - i))
    );
    expect(result.current.stats.totalGuests).toBe(count * 2);
    expect(getDocs).toHaveBeenCalledTimes(1);
  }
);

it('maps only active upcoming locations and changes periods without another read', async () => {
  const entry = (
    id: string,
    days: number,
    status = 'active',
    location = 'Poznań'
  ) =>
    ({
      id,
      status,
      location,
      date: new Date(Date.now() + days * 86400000),
    }) as Event;
  const read = vi
    .spyOn(EventService, 'getDashboardEvents')
    .mockResolvedValueOnce([
      entry('past', -1),
      entry('cancelled', 1, 'cancelled'),
      entry('complete', 1, 'completed'),
      entry('unknown', 1, 'active', ' '),
      entry('later', 50),
      entry('month', 15),
      entry('week', 2),
    ]);
  const { result } = dashboard();
  await waitFor(() => expect(result.current.hasMapEvents).toBe(true));
  const ids = () => result.current.mapEvents.map(e => e.id);
  expect(ids()).toEqual(['week', 'month', 'later']);
  act(() => result.current.setMapDays(7));
  expect(ids()).toEqual(['week']);
  act(() => result.current.setMapDays(30));
  expect(ids()).toEqual(['week', 'month']);
  act(() => result.current.setMapDays(0));
  expect(ids()).toEqual(['week', 'month', 'later']);
  expect(read).toHaveBeenCalledTimes(1);
});

it('distinguishes failure from an empty account and retries only the failed read', async () => {
  vi.mocked(getDocs)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(eventRecords(0));
  const { result } = dashboard();
  await waitFor(() => expect(result.current.isError).toBe(true));
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.isError).toBe(false));
  expect(result.current.stats.totalEvents).toBe(0);
  expect(getDocs).toHaveBeenCalledTimes(2);
  expect(EventService.getRecentActivities).toHaveBeenCalledTimes(1);
});
