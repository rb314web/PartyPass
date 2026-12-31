import { useTranslation } from 'react-i18next';
import { tr } from '../../../../i18n/tr';
import { getIntlLocale } from '../../../../utils/locale';
import { eventZone, daysUntilEvent } from '../../../../utils/eventWallTime';
// components/dashboard/Events/EventCard/EventCard.tsx
import { useDateFormats } from '../../../../hooks/useAppearance';
import React, { useState, useEffect, useRef, memo } from 'react';
import {
  Calendar,
  MapPin,
  Users,
  MoreVertical,
  Edit,
  Copy,
  Trash2,
  Eye,
  Clock,
  CalendarClock,
  CheckCircle2,
  AlertTriangle,
  Award,
} from 'lucide-react';
import { Event } from '../../../../types';
import EventArtwork from '../shared/EventArtwork';
import './EventCard.scss';

interface EventCardProps {
  event: Event;
  onAction: (
    eventId: string,
    action: 'edit' | 'duplicate' | 'delete' | 'view'
  ) => void;
  getStatusColor: (status: Event['status']) => string;
  getStatusLabel: (status: Event['status']) => string;
}

const EventCard: React.FC<EventCardProps> = ({
  event,
  onAction,
  getStatusColor,
  getStatusLabel,
}) => {
  useTranslation();
  const display = useDateFormats();
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showMenu) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [showMenu]);

  const getDateLabel = (item: Event) => {
    const zone = eventZone(item.timeZone);
    const days = daysUntilEvent(item.date, zone);
    if (days === 0) return tr('Dzisiaj');
    if (days === 1) return tr('Jutro');
    if (days < 0) return tr('Minęło');
    return days <= 7 ? tr('Za {{days}} dni', { days }) : display.date(item.date, zone);
  };

  const getGuestStats = () => {
    const total = event.guestCount;
    const accepted = event.acceptedCount;
    const pending = event.pendingCount;
    const declined = event.declinedCount;

    return { total, accepted, pending, declined };
  };

  const getStatusTone = (status: Event['status']) => {
    switch (status) {
      case 'active':
        return 'var(--color-success-light)';
      case 'completed':
        return 'var(--color-primary-light)';
      case 'cancelled':
        return 'var(--color-error-light)';
      default:
        return 'var(--bg-tertiary)';
    }
  };

  const getStatusIcon = (status: Event['status']) => {
    switch (status) {
      case 'active':
        return <CheckCircle2 size={14} />;
      case 'completed':
        return <Award size={14} />;
      case 'cancelled':
        return <AlertTriangle size={14} />;
      default:
        return <Clock size={14} />;
    }
  };

  const guestStats = getGuestStats();
  const responseRate =
    guestStats.total > 0 ? (guestStats.accepted / guestStats.total) * 100 : 0;
  const statusColor = getStatusColor(event.status);
  const statusTone = getStatusTone(event.status);
  const statusIcon = getStatusIcon(event.status);
  const visibleTags = event.tags?.slice(0, 3) || [];
  const remainingTags = Math.max(
    (event.tags?.length || 0) - visibleTags.length,
    0
  );
  const dateLabel = getDateLabel(event);
  const formattedDate = display.date(event.date, eventZone(event.timeZone));
  const formattedTime = display.time(event.date, eventZone(event.timeZone));
  const dateDay = event.date.toLocaleDateString(getIntlLocale(),{timeZone:eventZone(event.timeZone),day:'numeric'});
  const dateMonth = event.date.toLocaleDateString(getIntlLocale(),{timeZone:eventZone(event.timeZone),month:'short'}).toUpperCase();
  const rsvpDeadlineLabel = event.rsvpDeadline
    ? tr('RSVP do {{join}}', { join: [display.date(new Date(event.rsvpDeadline), eventZone(event.timeZone)), display.time(new Date(event.rsvpDeadline), eventZone(event.timeZone))].join(', ') })
    : tr('RSVP do dnia wydarzenia');
  
  // Skrócona lokalizacja - tylko pierwsze 2-3 elementy
  const trimmedLocation = event.location?.trim() || '';
  const locationParts = trimmedLocation.split(',').map(part => part.trim());
  const shortLocation = locationParts.slice(0, 2).join(', ');
  const locationLabel = trimmedLocation || tr('Brak lokalizacji');
  const displayedLocation = shortLocation || locationLabel;

  const handleCardActivate = () => {
    setShowMenu(false);
    onAction(event.id, 'view');
  };

  return (
    <article
      className="event-card"
      tabIndex={0}
      role="button"
      onClick={handleCardActivate}
      onKeyDown={eventKey => {
        if (eventKey.key === 'Escape' && showMenu) {
          setShowMenu(false);
          menuRef.current?.querySelector('button')?.focus();
          return;
        }
        if (eventKey.target !== eventKey.currentTarget) return;
        if (eventKey.key === 'Enter' || eventKey.key === ' ') {
          eventKey.preventDefault();
          handleCardActivate();
        }
      }}
      style={
        {
          '--event-card-accent': statusColor,
          '--event-card-accent-soft': statusTone,
        } as React.CSSProperties
      }
    >
      <EventArtwork event={event} className="event-card__cover" />
      <header className="event-card__top">
        <div className="event-card__date-badge" aria-hidden="true">
          <span className="event-card__date-day">{dateDay}</span>
          <span className="event-card__date-month">{dateMonth}</span>
        </div>

        <div className="event-card__top-content">
          <div className="event-card__top-row">
            <div
              className="event-card__status-chip"
              aria-label={tr('Status wydarzenia: {{status}}', { status: getStatusLabel(event.status) })}
            >
              <span className="event-card__status-icon">{statusIcon}</span>
              {getStatusLabel(event.status)}
            </div>
            <div className="event-card__menu" ref={menuRef}>
              <button
                className="event-card__menu-trigger"
                onClick={menuClick => {
                  menuClick.stopPropagation();
                  setShowMenu(prev => !prev);
                }}
                aria-haspopup="menu"
                aria-expanded={showMenu}
                aria-label={tr('Akcje wydarzenia: {{title}}', { title: event.title })}
              >
                <MoreVertical size={18} />
              </button>
              {showMenu && (
                <div
                  className="event-card__menu-dropdown"
                  role="menu"
                  onClick={dropdownClick => dropdownClick.stopPropagation()}
                >
                  <button
                    onClick={btnClick => {
                      btnClick.stopPropagation();
                      onAction(event.id, 'view');
                      setShowMenu(false);
                    }}
                  >
                    <Eye size={16} />
                    {tr('Zobacz szczegóły')}
                  </button>
                  <button
                    onClick={btnClick => {
                      btnClick.stopPropagation();
                      onAction(event.id, 'edit');
                      setShowMenu(false);
                    }}
                  >
                    <Edit size={16} />
                    {tr('Edytuj')}
                  </button>
                  <button
                    onClick={btnClick => {
                      btnClick.stopPropagation();
                      onAction(event.id, 'duplicate');
                      setShowMenu(false);
                    }}
                  >
                    <Copy size={16} />
                    {tr('Duplikuj')}
                  </button>
                  <button
                    className="event-card__menu-delete"
                    onClick={btnClick => {
                      btnClick.stopPropagation();
                      onAction(event.id, 'delete');
                      setShowMenu(false);
                    }}
                  >
                    <Trash2 size={16} />
                    {tr('Usuń')}
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="event-card__top-meta">
            <span className="event-card__top-line">
              <Calendar size={14} aria-hidden="true" />
              <span>{formattedDate}</span>
            </span>
            <span className="event-card__top-line">
              <Clock size={14} aria-hidden="true" />
              <span>{formattedTime}</span>
              <span className="event-card__top-pill">{dateLabel}</span>
            </span>
            <span className="event-card__top-line">
              <MapPin size={14} aria-hidden="true" />
              <span
                className="event-card__top-text"
                title={locationLabel}
                aria-label={tr('Lokalizacja: {{location}}', { location: locationLabel })}
              >
                {displayedLocation}
              </span>
            </span>
            <span className="event-card__top-line">
              <CalendarClock size={14} aria-hidden="true" />
              <span className="event-card__top-text">{rsvpDeadlineLabel}</span>
            </span>
          </div>
        </div>
      </header>

      <div className="event-card__content">
        <h3 className="event-card__title" title={event.title}>{event.title}</h3>
        {event.description && (
          <p className="event-card__description">{event.description}</p>
        )}

        <div className="event-card__meta">
          <div className="event-card__meta-item">
            <Users size={16} aria-hidden="true" />
            <span>
              {tr('{{accepted}}/{{total}} potwierdzonych', { accepted: guestStats.accepted, total: guestStats.total })}
            </span>
          </div>
          {guestStats.pending > 0 && (
            <div className="event-card__meta-item">
              <Clock size={16} aria-hidden="true" />
              <span className="event-card__pending-chip">
                {tr('{{pending}} oczekuje', { pending: guestStats.pending })}
              </span>
            </div>
          )}
          {visibleTags.length > 0 && (
            <ul className="event-card__tags" aria-label={tr('Tagi wydarzenia')}>
              {visibleTags.map((tag, index) => (
                <li key={`${tag}-${index}`} title={tag}>{tag}</li>
              ))}
              {remainingTags > 0 && <li>+{remainingTags}</li>}
            </ul>
          )}
        </div>

        {guestStats.total > 0 && (
          <div
            className="event-card__progress"
            aria-label={tr('Potwierdzono {{value}}% zaproszeń', { value: Math.round(responseRate) })}
          >
            <div className="event-card__progress-track">
              <div
                className="event-card__progress-fill"
                style={{ width: `${responseRate}%` }}
              />
            </div>
            <div className="event-card__progress-meta">
              <span>{tr('{{value}}% potwierdzonych', { value: Math.round(responseRate) })}</span>
            </div>
          </div>
        )}
      </div>

      <footer className="event-card__footer">
        <span className="event-card__created">
          {tr('Utworzono {{display}}', { display: display.date(event.createdAt) })}
        </span>

        {event.status === 'active' && event.date.getTime() >= Date.now() && (
          <span className="event-card__countdown">
            <Clock size={12} aria-hidden="true" />
            {getDateLabel(event)}
          </span>
        )}
      </footer>
    </article>
  );
};

export default memo(EventCard);
