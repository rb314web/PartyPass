import { tr } from '../../../i18n/tr';
import { trMessage } from '../../../i18n/tr';
import { getDateFnsLocale } from '../../../utils/locale';
import { format, isSameDay, isYesterday, isToday } from 'date-fns';
import type { Activity } from '../../../types';

export const categories = {
  get all() { return tr('Wszystkie'); },
  guest: 'RSVP',
  get event() { return tr('Wydarzenia'); },
  get contact() { return tr('Kontakty'); },
};
export type Category = keyof typeof categories;
export type Selection = Category | Activity['type'];
export const labels: Record<Activity['type'], string> = {
  get guest_accepted() { return tr('Potwierdzenie'); },
  get guest_declined() { return tr('Odmowa'); },
  get guest_maybe() { return tr('Może'); },
  get guest_response() { return tr('Odpowiedź'); },
  get event_created() { return tr('Utworzono'); },
  get event_updated() { return tr('Zmieniono'); },
  get event_duplicated() { return tr('Skopiowano'); },
  get event_deleted() { return tr('Usunięto'); },
  get event_cancelled() { return tr('Odwołano'); },
  get contact_added() { return tr('Dodano kontakt'); },
  get contact_updated() { return tr('Zmieniono kontakt'); },
};

export function categoryOf(type: Selection): Category {
  if (type.startsWith('guest')) return 'guest';
  if (type.startsWith('contact')) return 'contact';
  if (type.startsWith('event')) return 'event';
  return 'all';
}

export function dayTitle(date: Date) {
  if (isToday(date)) return tr('Dzisiaj');
  if (isYesterday(date)) return tr('Wczoraj');
  const day = format(date, 'EEEE', {locale: getDateFnsLocale()});
  return day[0].toUpperCase()+day.slice(1);
}

export function normalize(value: string) {
  return value.trim().toLocaleLowerCase('pl').replace(/ł/g,'l')
    .normalize('NFD').replace(/\p{M}/gu,'');
}

export function describeActivity(item: Activity, eventNames: Map<string,string>) {
  const category = categoryOf(item.type);
  const message = trMessage(item.message);
  const title = item.eventTitle || item.metadata?.newEventTitle || item.metadata?.eventTitle
    || (item.eventId && eventNames.get(item.eventId)) || '';
  const label = labels[item.type] || tr('Aktywność');
  const name = item.guestName || (category === 'guest' ? item.message.split(': ')[0] : '');
  const heading = category === 'guest' ? name || message : title || message;
  const detail = category === 'guest'
    ? title || (name && item.message !== name ? trMessage(item.message.slice(name.length+2)) : '')
    : item.type === 'event_duplicated' && title ? message : '';
  const link = item.type === 'event_deleted' ? undefined :
    item.eventId ? '/dashboard/events/'+encodeURIComponent(item.eventId)
    : item.contactId || item.eventGuestId ? '/dashboard/contacts' : undefined;
  return { ...item, title, label, name, heading, detail, category, link,
    text: normalize([heading, title, message, label].join(' ')) };
}

export type Entry = ReturnType<typeof describeActivity>;
export function summarize(rows: Entry[], selection: Selection, day: number | null) {
  const categoryCounts = { all: 0, guest: 0, event: 0, contact: 0 };
  const dayCounts = new Map<number, number>();
  const typeCounts = new Map<Activity['type'],number>();
  const matching = rows.filter(row => {
    const number = row.timestamp.getDate();
    const matchesDay = day === null || day === number;
    const matchesType = selection === 'all' || row.type === selection || row.category === selection;
    if(matchesType) dayCounts.set(number, (dayCounts.get(number) || 0)+1);
    if(matchesDay) {
      categoryCounts.all++;
      if (row.category !== 'all') categoryCounts[row.category]++;
      typeCounts.set(row.type, (typeCounts.get(row.type)||0)+1);
    }
    return matchesDay && matchesType;
  });
  return {matching, categoryCounts, dayCounts, typeCounts};
}

export function groupByDay(entries: Entry[]) {
  const groups: {date: Date; rows: Entry[]}[] = [];
  for(const entry of entries) {
    const last = groups[groups.length - 1];
    if(last && isSameDay(last.date,entry.timestamp)) last.rows.push(entry);
    else groups.push({date: entry.timestamp, rows:[entry]});
  }
  return groups;
}
