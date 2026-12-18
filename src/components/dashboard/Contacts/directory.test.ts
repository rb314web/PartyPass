import { expect, it, vi } from 'vitest';
import { loadDirectory } from './directory';
import { EventService } from '../../../services/firebase/eventService';
import { EventGuestService } from '../../../services/firebase/eventGuestService';

vi.mock('../../../services/firebase/eventService', () => ({
  EventService: { getUserEvents: vi.fn() },
}));
vi.mock('../../../services/firebase/eventGuestService', () => ({
  EventGuestService: { getDirectoryLinks: vi.fn() },
}));

it('loads every event page and orders each contact history by date', async () => {
  const getEvents = vi.mocked(EventService.getUserEvents);
  const event = (id: string) => ({ id, date: new Date(Number(id)) });
  const page = (id: string, hasMore: boolean) =>
    ({
      events: [event(id)],
      hasMore,
      lastDoc: hasMore ? { id } : null,
    }) as Awaited<ReturnType<typeof EventService.getUserEvents>>;
  getEvents
    .mockResolvedValueOnce(page('1', true))
    .mockResolvedValueOnce(page('2', false));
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
  expect(getEvents).toHaveBeenNthCalledWith(2, 'user', {}, 100, { id: '1' });
  expect(result.history.get('a')?.map(item => item.id)).toEqual(['2', '1']);
  expect(result.history.get('b')?.map(item => item.id)).toEqual(['1']);
});
