import { tr } from '../../../i18n/tr';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  eachWeekOfInterval,
  endOfMonth,
  isSameMonth,
  startOfDay,
  startOfMonth,
} from 'date-fns';
import { useTranslation } from 'react-i18next';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CalendarRange,
  Clock,
  MapPin,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Event } from '../../../types';
import EventArtwork from '../Events/shared/EventArtwork';
import './CompactCalendar.scss';

interface CompactCalendarProps {
  events: Event[];
  /** Pierwsze wydarzenie z wyróżnionej karty pomijamy tylko na liście. */
  excludeEventId?: string;
}

function formatTime(date: Date, locale: string) {
  return date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function EventDay({
  events,
  dateLabel,
  locale,
  children,
}: {
  events: Event[];
  dateLabel: string;
  locale: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<'hover' | 'open' | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!preview) return;
    const dismiss = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) setPreview(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (container.current?.contains(document.activeElement))
          trigger.current?.focus();
        setPreview(null);
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [preview]);

  return (
    <div
      className="compact-calendar__events"
      ref={container}
      onPointerEnter={e => {
        if (e.pointerType === 'mouse' && !preview) setPreview('hover');
      }}
      onPointerLeave={e => {
        if (e.pointerType === 'mouse') setPreview(null);
      }}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPreview(null);
      }}
    >
      {events.length === 1 ? (
        <Link
          className="compact-calendar__trigger"
          to={`/dashboard/events/${events[0].id}`}
          aria-label={`${dateLabel}, ${events[0].title}`}
        >
          {children}
        </Link>
      ) : (
        <button
          type="button"
          className="compact-calendar__trigger"
          ref={trigger}
          aria-expanded={!!preview}
          aria-label={`${dateLabel}, ${t('dashboardHome.calendarEvents', { count: events.length })}`}
          onClick={() => setPreview(preview === 'open' ? null : 'open')}
        >
          {children}
        </button>
      )}
      {preview && (
        <div className="compact-calendar__preview">
          {events.map(event => (
            <Link key={event.id} to={`/dashboard/events/${event.id}`}>
              <strong>{event.title}</strong>
              <span className="compact-calendar__meta">
                <Clock size={13} aria-hidden />
                {formatTime(event.date, locale)}
                {event.location && (
                  <>
                    <MapPin size={13} aria-hidden />
                    <span>{event.location}</span>
                  </>
                )}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function CompactCalendar({
  events,
  excludeEventId,
}: CompactCalendarProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith('en') ? 'en-GB' : 'pl-PL';
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const today = startOfDay(new Date());
  const weeks = eachWeekOfInterval(
    { start: month, end: endOfMonth(month) },
    { weekStartsOn: 1 }
  );
  const weekdays =
    locale === 'pl-PL'
      ? ['Pn', 'Wt', tr('Śr'), 'Cz', 'Pt', 'Sb', 'Nd']
      : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

  const { byDay, ordered } = useMemo(() => {
    const ordered = [...events].sort(
      (a, b) => a.date.getTime() - b.date.getTime()
    );
    const byDay = new Map<number, Event[]>();
    for (const event of ordered) {
      const key = startOfDay(event.date).getTime();
      const bucket = byDay.get(key);
      if (bucket) bucket.push(event);
      else byDay.set(key, [event]);
    }
    return { byDay, ordered };
  }, [events]);

  const upcoming = ordered
    .filter(event => event.id !== excludeEventId && event.date >= today)
    .slice(0, 4);

  function timeLabel(date: Date) {
    const diff = differenceInCalendarDays(date, today);
    if (diff === 0) return t('dashboardHome.countdownToday');
    if (diff === 1) return t('dashboardHome.countdownTomorrow');
    if (diff < 7) return t('dashboardHome.countdownDays', { count: diff });
    return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  }

  return (
    <div className="compact-calendar">
      <div className="compact-calendar__card">
        <div className="compact-calendar__header">
          <div className="compact-calendar__icon">
            <CalendarDays size={20} aria-hidden />
          </div>
          <h3 className="compact-calendar__month" aria-live="polite">
            {month.toLocaleDateString(locale, { month: 'long' })}{' '}
            <span>{month.getFullYear()}</span>
          </h3>
          <div className="compact-calendar__nav">
            <button
              type="button"
              onClick={() => setMonth(addMonths(month, -1))}
              aria-label={t('dashboardHome.calendarPrevMonth')}
            >
              <ChevronLeft size={17} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => setMonth(startOfMonth(today))}
              disabled={isSameMonth(today, month)}
              aria-label={t('dashboardHome.calendarToday')}
            >
              {t('dashboardHome.countdownToday')}
            </button>
            <button
              type="button"
              onClick={() => setMonth(addMonths(month, 1))}
              aria-label={t('dashboardHome.calendarNextMonth')}
            >
              <ChevronRight size={17} aria-hidden />
            </button>
          </div>
        </div>

        <table
          className="compact-calendar__grid"
          aria-label={month.toLocaleDateString(locale, {
            month: 'long',
            year: 'numeric',
          })}
        >
          <thead>
            <tr>
              {weekdays.map((day, index) => (
                <th
                  scope="col"
                  key={day}
                  aria-label={addDays(weeks[0], index).toLocaleDateString(
                    locale,
                    { weekday: 'long' }
                  )}
                >
                  {day}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map(monday => (
              <tr key={monday.getTime()}>
                {weekdays.map((_, column) => {
                  const date = addDays(monday, column);
                  const outside = !isSameMonth(date, month);
                  const current =
                    !outside && date.getTime() === today.getTime();
                  const dayEvents = outside
                    ? undefined
                    : byDay.get(date.getTime());
                  const number = (
                    <span className="compact-calendar__number">
                      {date.getDate()}
                    </span>
                  );
                  return (
                    <td
                      key={date.getTime()}
                      aria-hidden={outside || undefined}
                      aria-current={current ? 'date' : undefined}
                      style={
                        dayEvents
                          ? ({ '--column': column } as React.CSSProperties)
                          : undefined
                      }
                    >
                      {dayEvents ? (
                        <EventDay
                          events={dayEvents}
                          dateLabel={date.toLocaleDateString(locale, {
                            dateStyle: 'long',
                          })}
                          locale={locale}
                        >
                          {number}
                          <span className="compact-calendar__dots" aria-hidden>
                            {dayEvents.slice(0, 3).map(event => (
                              <span key={event.id} />
                            ))}
                          </span>
                        </EventDay>
                      ) : (
                        number
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="compact-calendar__card compact-calendar__card--timeline">
        <div className="compact-calendar__header">
          <div className="compact-calendar__icon">
            <CalendarRange size={20} aria-hidden />
          </div>
          <h3>{t('dashboardHome.calendarUpcoming')}</h3>
        </div>
        <div className="compact-calendar__timeline">
          {upcoming.map(event => (
            <Link
              key={event.id}
              className="compact-calendar__item"
              to={`/dashboard/events/${event.id}`}
            >
              <EventArtwork
                event={event}
                className="compact-calendar__thumbnail"
              />
              <div className="compact-calendar__details">
                <div className="compact-calendar__date">
                  {timeLabel(event.date)} <span>·</span>{' '}
                  {formatTime(event.date, locale)}
                </div>
                <div className="compact-calendar__title">{event.title}</div>
                {(event.location || event.guestCount > 0) && (
                  <div className="compact-calendar__meta">
                    {event.location && (
                      <>
                        <MapPin size={13} aria-hidden />
                        <span>{event.location}</span>
                      </>
                    )}
                    {event.guestCount > 0 && (
                      <>
                        <Users size={13} aria-hidden />
                        {t('dashboardHome.guest', { count: event.guestCount })}
                      </>
                    )}
                  </div>
                )}
              </div>
              <ChevronRight
                className="compact-calendar__arrow"
                size={17}
                aria-hidden
              />
            </Link>
          ))}
          {!upcoming.length && (
            <div className="compact-calendar__empty">
              <CalendarDays size={30} aria-hidden />
              {t('dashboardHome.calendarNoUpcoming')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
