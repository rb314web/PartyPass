import { getDateFnsLocale } from '../../../utils/locale';
import React from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import {
  CalendarPlus, CalendarClock, CalendarX, Check, ChevronRight, Copy, HelpCircle,
  Mail, Trash2, UserPlus, UserPen, X, type LucideIcon,
} from 'lucide-react';
import type { Activity } from '../../../types';
import { dayTitle, Entry, groupByDay } from './activityModel';

const styles: Record<Activity['type'], [LucideIcon, string]> = {
  guest_accepted: [Check,'mint'],
  guest_declined: [X,'rose'],
  guest_maybe: [HelpCircle,'amber'],
  guest_response: [Mail,'blue'],
  event_created: [CalendarPlus,'violet'],
  event_updated: [CalendarClock,'blue'],
  event_duplicated: [Copy,'violet'],
  event_deleted: [Trash2,'rose'],
  event_cancelled: [CalendarX,'rose'],
  contact_added: [UserPlus,'blue'],
  contact_updated: [UserPen,'blue'],
};

function TimelineRow({entry}:{entry:Entry}) {
  const [Icon,tone]=styles[entry.type] ?? [Mail,'blue'];
  const initials = entry.name?.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0)).join('').toLocaleUpperCase('pl');
  const content = <>
    <time dateTime={entry.timestamp.toISOString()} title={format(entry.timestamp,'dd.MM.yyyy HH:mm')}>{format(entry.timestamp,'HH:mm')}</time>
    <span className="activities__portrait" aria-hidden>
      {initials ? <>{initials}<i><Icon size={12} strokeWidth={3}/></i></> : <Icon size={19}/>}
    </span>
    <span className="activities__copy">
      <strong>{entry.heading}</strong>
      {entry.detail && <span>{entry.detail}</span>}
    </span>
    <span className="activities__label">{entry.label}</span>
    {entry.link && <ChevronRight className="activities__arrow" size={17} aria-hidden/>}
  </>;
  const className='activities__row tone-'+tone;
  return entry.link ? <Link className={className} to={entry.link}>{content}</Link> : <div className={className}>{content}</div>;
}

export default function ActivityTimeline({entries}:{entries:Entry[]}) {
  return <div className="activities__timeline">
    {groupByDay(entries).map(({date,rows})=>
      <section key={format(date,'yyyy-MM-dd')}>
        <h3>{dayTitle(date)} <span>{format(date,'d MMMM',{locale: getDateFnsLocale()})}</span></h3>
        <ol>{rows.map(row=><li key={row.id}><TimelineRow entry={row}/></li>)}</ol>
      </section>)}
  </div>;
}
