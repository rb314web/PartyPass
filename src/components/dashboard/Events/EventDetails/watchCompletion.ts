import { EventService } from '../../../../services/firebase/eventService';
import type { Event } from '../../../../types';

// The server supplies the delay so a skewed device clock cannot trigger a loop.
export function watchCompletion(
  id: string,
  owner: string,
  receive: (event: Event | null) => void
) {
  let active = true;
  let timer: number | undefined;
  let retry = false;
  let scheduled = false;
  let backoff = 5000;

  function schedule(delay: number) {
    timer = window.setTimeout(
      check,
      Math.min(2147483647, Math.max(1000, delay))
    );
  }

  async function check() {
    window.clearTimeout(timer);
    retry = false;
    try {
      const remaining = await EventService.completeIfPast(id, owner);
      if (!active) return;
      if (remaining !== undefined && !scheduled) {
        scheduled = true;
        backoff = 5000;
        schedule(remaining);
        return;
      }
      const updated = await EventService.getEventById(id, owner);
      if (!active) return;
      receive(updated);
      if (updated?.status === 'active') schedule(remaining ?? 5000);
    } catch (error) {
      if (!active) return;
      const code = (error as { code?: string }).code;
      if (code === 'functions/permission-denied') {
        // A callable failure alone does not establish that the event disappeared.
        try {
          const current = await EventService.getEventById(id, owner);
          if (active) receive(current);
          return;
        } catch {
          // A temporary read error may recover on reconnect.
        }
      }
      if (
        code === 'functions/invalid-argument' ||
        code === 'functions/failed-precondition'
      ) {
        console.error('Nie można zakończyć wydarzenia.', error);
        return;
      }
      retry = true;
      schedule(backoff);
      backoff = Math.min(backoff * 2, 300000);
    }
  }

  function reconnect() {
    if (retry) void check();
  }

  window.addEventListener('online', reconnect);
  void check();
  return () => {
    active = false;
    window.clearTimeout(timer);
    window.removeEventListener('online', reconnect);
  };
}
