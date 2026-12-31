import { useCallback, useEffect, useState } from 'react';
import type { Event } from '../types';
import { getRsvpResponseDeadline } from '../utils/rsvpEventHelpers';

/** Recheck on submit as a background tab can deliver its timer late. */
export function useRsvpDeadline(
  event: Pick<Event, 'date' | 'rsvpDeadline'> | null
) {
  const deadline = event?.date
    ? getRsvpResponseDeadline(event).date.getTime()
    : Infinity;
  const [closed, setClosed] = useState(() => Date.now() >= deadline);
  const checkDeadline = useCallback(() => {
    const expired = Date.now() >= deadline;
    setClosed(expired);
    return expired;
  }, [deadline]);

  useEffect(() => {
    let timer: number;
    function check() {
      window.clearTimeout(timer);
      if (!checkDeadline() && Number.isFinite(deadline)) {
        timer = window.setTimeout(
          check,
          Math.min(deadline - Date.now(), 2147483647)
        );
      }
    }
    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [deadline, checkDeadline]);

  return { closed: closed || Date.now() >= deadline, checkDeadline };
}
