import { useMemo, useState, useEffect } from 'react';
import { useQueries } from '@tanstack/react-query';
import { queryKeys } from '../config/queryClient';
import {
  EventService,
  summarizeEvents,
} from '../services/firebase/eventService';
import { ContactService } from '../services/firebase/contactService';
import type { Activity, Event } from '../types';

export function useDashboardHomeData(userId?: string) {
  const enabled = Boolean(userId);

  const [contactsQuery, activitiesQuery, eventsQuery] = useQueries({
    queries: [
      {
        queryKey: queryKeys.dashboardContactCount(userId ?? ''),
        queryFn: () => ContactService.getContactCount(userId!),
        enabled,
      },
      {
        queryKey: queryKeys.dashboardActivities(userId ?? ''),
        queryFn: () => EventService.getRecentActivities(userId!, 10),
        enabled,
      },
      {
        queryKey: queryKeys.dashboardEvents(userId ?? ''),
        queryFn: () => EventService.getDashboardEvents(userId!),
        enabled,
      },
    ],
  });

  const events = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);

  const [mapDays, setMapDays] = useState(0);
  const [tick, setTick] = useState(Date.now);
  const upcoming = useMemo(
    () =>
      events
        .filter(
          (event: Event) =>
            event.status === 'active' && event.date.getTime() > tick
        )
        .sort((a: Event, b: Event) => a.date.getTime() - b.date.getTime()),
    [events, tick]
  );
  const calendarEvents = useMemo(
    () => events.filter((event: Event) => event.status !== 'cancelled'),
    [events]
  );
  const upcomingEvents = useMemo(() => upcoming.slice(0, 5), [upcoming]);
  const mappable = useMemo(
    () => upcoming.filter((event: Event) => event.location?.trim()),
    [upcoming]
  );
  const mapEvents = useMemo(() => {
    if (!mapDays) return mappable;
    const end = tick + mapDays * 86400000;
    return mappable.filter((event: Event) => event.date.getTime() <= end);
  }, [mappable, mapDays, tick]);

  // Refresh only when the next event starts or enters the selected window.
  useEffect(() => {
    const nextOutside = mapDays && mappable[mapEvents.length];
    const boundary = Math.min(
      upcoming[0]?.date.getTime() ?? Infinity,
      nextOutside ? nextOutside.date.getTime() - mapDays * 86400000 : Infinity
    );
    if (!Number.isFinite(boundary)) return;
    const timer = window.setTimeout(
      () => setTick(Date.now()),
      Math.min(2147483647, Math.max(0, boundary - Date.now()) + 1)
    );
    return () => window.clearTimeout(timer);
  }, [upcoming, mappable, mapEvents.length, mapDays]);

  const isInitialLoading =
    enabled &&
    (contactsQuery.isPending ||
      activitiesQuery.isPending ||
      eventsQuery.isPending);

  return {
    stats: useMemo(() => summarizeEvents(events), [events]),
    totalContacts: contactsQuery.data ?? 0,
    activities: (activitiesQuery.data ?? []) as Activity[],
    calendarEvents,
    mapEvents,
    hasMapEvents: mappable.length > 0,
    mapDays,
    setMapDays: (days: number) => {
      setTick(Date.now());
      setMapDays(days);
    },
    upcomingEvents,
    isInitialLoading,
    retry: () => {
      if (eventsQuery.isError) void eventsQuery.refetch();
      if (contactsQuery.isError) void contactsQuery.refetch();
      if (activitiesQuery.isError) void activitiesQuery.refetch();
    },
    isError:
      activitiesQuery.isError || contactsQuery.isError || eventsQuery.isError,
  };
}
