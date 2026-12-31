import { useMemo } from 'react';
import type { Event } from '../../../../types';
import { fromWallTime } from '../../../../utils/eventWallTime';

interface DateFields {
  date: string;
  time: string;
  rsvpDeadlineDate: string;
  rsvpDeadlineTime: string;
}

// Use the same instants for validation, reminder previews and the saved event.
export function useEventDates(
  { date, time, rsvpDeadlineDate, rsvpDeadlineTime }: DateFields,
  zone: string,
  original?: Pick<Event, 'date' | 'rsvpDeadline'> | null
) {
  const eventDate = useMemo(
    () => fromWallTime(date + 'T' + time, zone, original?.date),
    [date, time, zone, original?.date]
  );
  const rsvpDeadline = useMemo(
    () =>
      rsvpDeadlineDate && rsvpDeadlineTime
        ? fromWallTime(
            rsvpDeadlineDate + 'T' + rsvpDeadlineTime,
            zone,
            original?.rsvpDeadline
          )
        : null,
    [rsvpDeadlineDate, rsvpDeadlineTime, zone, original?.rsvpDeadline]
  );
  return { eventDate, rsvpDeadline };
}
