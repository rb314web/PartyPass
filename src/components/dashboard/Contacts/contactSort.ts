import type { Contact, Event } from '../../../types';

export const contactSortOptions = [
  ['firstName', 'Imię'],
  ['lastName', 'Nazwisko'],
  ['email', 'E-mail'],
  ['phone', 'Telefon'],
] as const;

type SortField = (typeof contactSortOptions)[number][0];
type SortableContact = Pick<Contact, SortField> & Partial<Contact>;
export const extraSorts = [
  ['created-desc', 'Ostatnio dodane'],
  ['updated-desc', 'Ostatnio zmienione'],
  ['count-desc', 'Najwięcej wydarzeń'],
  ['latest-desc', 'Ostatnie wydarzenie'],
  ['favorites-desc', 'Ulubione najpierw'],
];
const collator = new Intl.Collator('pl', {
  sensitivity: 'base',
  numeric: true,
});

export function createContactComparator(
  sort: string,
  history?: Map<string, Event[]>
) {
  const [key, direction] = sort.split('-');
  const field =
    contactSortOptions.find(([name]) => name === key)?.[0] ?? 'firstName';
  const value = (contact: SortableContact) =>
    field === 'phone'
      ? contact.phone?.replace(/\D/g, '')
      : contact[field]?.trim();

  return (a: SortableContact, b: SortableContact) => {
    const score = (c: SortableContact) => {
      const events = history?.get(c.id ?? '');
      switch (key) {
        case 'created':
          return c.createdAt?.getTime() ?? 0;
        case 'updated':
          return (c.updatedAt ?? c.createdAt)?.getTime() ?? 0;
        case 'count':
          return events?.length ?? 0;
        case 'latest':
          return (
            events?.find(e => e.date.getTime() <= Date.now())?.date.getTime() ??
            0
          );
        case 'favorites':
          return Number(c.tags?.includes('Ulubione') ?? false);
        default:
          return 0;
      }
    };
    if (extraSorts.some(([name]) => name === sort))
      return score(b) - score(a) || collator.compare(a.firstName, b.firstName);
    const left = value(a);
    const right = value(b);
    // Keep missing values at the end in both directions.
    if (!left && right) return 1;
    if (left && !right) return -1;
    const order =
      collator.compare(left ?? '', right ?? '') ||
      collator.compare(a.firstName, b.firstName) ||
      collator.compare(a.lastName, b.lastName);
    return direction === 'desc' ? -order : order;
  };
}
