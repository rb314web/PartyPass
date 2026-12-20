import type { Event } from '../../../types';
import { groupLocations, type EventLocation } from './groupLocations';

it('separates nearby pins as the zoom increases and keeps identical addresses together', () => {
  const points = [0, 0, 10, 70].map(
    (x, i): EventLocation => ({
      event: { id: String(i) } as Event,
      position: [x, 0],
    })
  );
  const groupsAt = (zoom: number) =>
    groupLocations(points, ([x, y]) => ({ x: x * zoom, y })).map(group =>
      group.members.map(member => member.event.id)
    );
  expect(groupsAt(1)).toEqual([['0', '1', '2'], ['3']]);
  expect(groupsAt(5)).toEqual([['0', '1'], ['2'], ['3']]);
});
