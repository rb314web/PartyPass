import { tr } from '../../../i18n/tr';
import type { Contact } from '../../../types';
import { normalize } from '../../../utils/normalizeSearch';
export { normalize };
type Searchable = Pick<
  Contact,
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'tags'
  | 'notes'
  | 'dietaryRestrictions'
>;

function near(a: string, b: string) {
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length)
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] &&
        a[i + 1] === b[i] &&
        a.slice(i + 2) === b.slice(i + 2))
    );
  return a.length > b.length
    ? a.slice(i + 1) === b.slice(i)
    : a.slice(i) === b.slice(i + 1);
}
export function matchFields(
  query: string,
  c: Searchable,
  titles: string[] = []
) {
  const text = normalize(query.trim());
  if (!text) return [];
  if (
    /^[+\d\s().-]+$/.test(text) &&
    /\d/.test(text) &&
    c.phone?.replace(/\D/g, '').includes(text.replace(/\D/g, ''))
  )
    return ['telefon'];
  const names = normalize(c.firstName + ' ' + c.lastName);
  const fields = [
    [tr('imię lub nazwisko'), names],
    ['e-mail', c.email],
    ['telefon', c.phone ?? ''],
    ['tag', c.tags?.join(' ') ?? ''],
    ['notatki', c.notes ?? ''],
    ['dieta', c.dietaryRestrictions ?? ''],
    ['wydarzenie', titles.join(' ')],
  ];
  const reasons = new Set<string>();
  for (const term of text.split(/\s+/)) {
    const found = fields.find(([, value]) => normalize(value).includes(term));
    if (found) reasons.add(found[0]);
    else if (
      /^[a-z]+$/.test(term) &&
      names.split(/\s+/).some(word => near(term, word))
    )
      reasons.add(tr('podobne nazwisko lub imię'));
    else return null;
  }
  return [...reasons];
}
export function createContactMatcher(query: string) {
  return (contact: Searchable, titles?: string[]) =>
    matchFields(query, contact, titles) !== null;
}
