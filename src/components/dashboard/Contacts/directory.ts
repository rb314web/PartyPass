import { queryClient, queryKeys } from '../../../config/queryClient';
import { EventService } from '../../../services/firebase/eventService';
import { EventGuestService } from '../../../services/firebase/eventGuestService';
import type { Event } from '../../../types';

export async function loadEvents(userId: string) {
  const events = await queryClient.fetchQuery({
    queryKey: queryKeys.dashboardEvents(userId),
    queryFn: () => EventService.getDashboardEvents(userId),
    retry: false,
  });
  return [...events].sort((a, b) => b.date.getTime() - a.date.getTime());
}

export type HistoryEntry = Event & {
  response?: {
    status: import('../../../types').GuestStatus;
    seats: number;
    sentAt?: Date;
    respondedAt?: Date;
    reply?: string;
    diet?: string;
    eventNotes?: string;
  };
};
type Directory = { events: Event[]; history: Map<string, HistoryEntry[]> };
export async function loadDirectory(
  userId: string,
  previous?: Directory,
  changedId?: string
): Promise<Directory> {
  const events = await loadEvents(userId);
  const unchanged = new Set(
    previous && changedId
      ? previous.events.filter(e => e.id !== changedId).map(e => e.id)
      : []
  );
  const links = await EventGuestService.getDirectoryLinks(
    events.map(e => e.id).filter(id => !unchanged.has(id))
  );
  const history = new Map<string, HistoryEntry[]>();
  const byId = new Map(events.map(event => [event.id, event]));
  if (previous && changedId) {
    for (const [id, entries] of previous.history) {
      const kept = entries.flatMap(entry => {
        const current = byId.get(entry.id);
        return current && unchanged.has(entry.id)
          ? [{ ...current, response: entry.response }]
          : [];
      });
      if (kept.length) history.set(id, kept);
    }
  }
  for (const event of events) {
    for (const [id, response] of links.get(event.id) ?? []) {
      const list = history.get(id) ?? [];
      list.push({ ...event, response });
      if (previous) list.sort((a, b) => b.date.getTime() - a.date.getTime());
      history.set(id, list);
    }
  }
  return { events, history };
}
