import type { Event } from '../../../types';

export interface EventLocation {
  event: Event;
  position: [number, number];
}

type Point = { x: number; y: number };

export function groupLocations(
  locations: EventLocation[],
  project: (position: EventLocation['position']) => Point
) {
  // Compare screen distances at the current zoom, so nearby pins separate
  // on zoom while events at the same address always remain accessible.
  const groups: { center: Point; members: EventLocation[] }[] = [];
  for (const location of locations) {
    const point = project(location.position);
    const group = groups.find(
      ({ center }) => Math.hypot(center.x - point.x, center.y - point.y) < 44
    );
    if (!group) {
      groups.push({ center: { x: point.x, y: point.y }, members: [location] });
      continue;
    }
    const size = group.members.push(location);
    group.center.x += (point.x - group.center.x) / size;
    group.center.y += (point.y - group.center.y) / size;
  }
  return groups;
}
