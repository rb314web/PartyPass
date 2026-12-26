import { expect, it, vi } from 'vitest';
import { loadDirectory } from './directory';
import { EventService } from '../../../services/firebase/eventService';
import { EventGuestService } from '../../../services/firebase/eventGuestService';

vi.mock('../../../services/firebase/eventService', () => ({
  EventService: { getDashboardEvents: vi.fn() },
}));
vi.mock('../../../services/firebase/eventGuestService', () => ({
  EventGuestService: { getDirectoryLinks: vi.fn() },
}));

it('uses all dashboard events and orders each contact history by date', async () => {
  const getEvents = vi.mocked(EventService.getDashboardEvents);
  const event = (id: string) => ({ id, date: new Date(Number(id)) });
  getEvents.mockResolvedValue([event('1'), event('2')] as Awaited<ReturnType<typeof getEvents>>);
  vi.mocked(EventGuestService.getDirectoryLinks).mockResolvedValue(
    new Map([
      [
        '1',
        new Map<
          string,
          { status: import('../../../types').GuestStatus; seats: number }
        >([
          ['a', { status: 'accepted', seats: 1 }],
          ['b', { status: 'pending', seats: 2 }],
        ]),
      ],
      [
        '2',
        new Map<
          string,
          { status: import('../../../types').GuestStatus; seats: number }
        >([['a', { status: 'maybe', seats: 1 }]]),
      ],
    ])
  );
  const result = await loadDirectory('user');
  expect(getEvents).toHaveBeenCalledWith('user');
  expect(result.history.get('a')?.map(item => item.id)).toEqual(['2', '1']);
  expect(result.history.get('b')?.map(item => item.id)).toEqual(['1']);
});
