import { tr } from '../../../i18n/tr';
import type { Contact, Event } from '../../../types';

export function availableSeats(event: Event) {
  return event.maxGuests > 0
    ? Math.max(0, event.maxGuests - (event.guestCount || 0))
    : Infinity;
}
export function planInvitations(
  contacts: Contact[],
  event: Event | undefined,
  history: Map<string, Event[]> | undefined,
  kind: string,
  planRemaining: number
) {
  const guests = contacts.filter(
    c => !history?.get(c.id)?.some(e => e.id === event?.id)
  );
  const needed = guests.length * (kind === 'individual' ? 1 : 2);
  const free = event ? Math.min(planRemaining, availableSeats(event)) : 0;
  const problem = !event
    ? tr('Wybierz wydarzenie')
    : !needed
      ? tr('Wszystkie wybrane osoby są już na liście gości.')
      : kind === 'individual_with_companion' && !event.allowPlusOne
        ? tr('Wydarzenie nie przewiduje osoby towarzyszącej.')
        : needed > free
          ? tr('Brak miejsc w wydarzeniu lub w planie.')
          : '';
  return {
    guests,
    needed,
    free,
    problem,
    skipped: contacts.length - guests.length,
  };
}
