import { tr, trCount } from '../../../../i18n/tr';
import { eventZone, daysUntilEvent } from '../../../../utils/eventWallTime';
// components/dashboard/Events/EventsList/EventsList.tsx
import { useDateFormats } from '../../../../hooks/useAppearance';
import React, { useState, useRef, useEffect } from 'react';
import {
  MapPin,
  Users,
  MoreVertical,
  Edit,
  Copy,
  Trash2,
  Eye,
  Clock,
  CheckCircle2,
  AlertCircle,
  Pause,
} from 'lucide-react';
import { Event } from '../../../../types';
import './EventsList.scss';

interface EventsListProps {
  events: Event[];
  onAction: (
    eventId: string,
    action: 'edit' | 'duplicate' | 'delete' | 'view'
  ) => void;
  getStatusColor: (status: Event['status']) => string;
  getStatusLabel: (status: Event['status']) => string;
}

const EventsList: React.FC<EventsListProps> = ({
  events,
  onAction,
  getStatusColor,
  getStatusLabel,
}) => {
  const display = useDateFormats();
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; right: number } | null>(null);
  const menuTriggerRefs = useRef<{ [key: string]: HTMLButtonElement | null }>({});

  useEffect(() => {
    if (activeMenu && menuTriggerRefs.current[activeMenu]) {
      const triggerButton = menuTriggerRefs.current[activeMenu];
      const rect = triggerButton!.getBoundingClientRect();
      setMenuPosition({
        top: rect.bottom + 8,
        right: window.innerWidth - rect.right,
      });
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (activeMenu) {
        setActiveMenu(null);
      }
    };

    if (activeMenu) {
      document.addEventListener('click', handleClickOutside);
    }

    return () => {
      document.removeEventListener('click', handleClickOutside);
    };
  }, [activeMenu]);

  const getDateLabel = (item: Event) => {
    const zone = eventZone(item.timeZone);
    const days = daysUntilEvent(item.date, zone);
    if (days === 0) return tr('Dzisiaj');
    if (days === 1) return tr('Jutro');
    if (days < 0) return tr('Minęło');
    return days <= 7 ? tr('Za {{days}} dni', { days }) : display.date(item.date, zone);
  };

  const getGuestStats = (event: Event) => {
    const total = event.guestCount;
    const accepted = event.acceptedCount;
    const pending = event.pendingCount;
    const declined = event.declinedCount;

    return { total, accepted, pending, declined };
  };

  const getStatusIcon = (status: Event['status']) => {
    switch (status) {
      case 'active':
        return <CheckCircle2 size={16} />;
      case 'completed':
        return <CheckCircle2 size={16} />;
      case 'cancelled':
        return <AlertCircle size={16} />;
      default:
        return <Pause size={16} />;
    }
  };

  const handleMenuAction = (
    eventId: string,
    action: 'edit' | 'duplicate' | 'delete' | 'view'
  ) => {
    setActiveMenu(null);
    onAction(eventId, action);
  };

  return (
    <div className="events-list">
      {/* Table Header */}
      <div className="events-list__header">
        <div className="events-list__header-cell events-list__header-cell--title">
          {tr('Wydarzenie')}
        </div>
        <div className="events-list__header-cell events-list__header-cell--date">
          {tr('Data i czas')}
        </div>
        <div className="events-list__header-cell events-list__header-cell--location">
          {tr('Lokalizacja')}
        </div>
        <div className="events-list__header-cell events-list__header-cell--guests">
          {tr('Goście')}
        </div>
        <div className="events-list__header-cell events-list__header-cell--status">
          {tr('Status')}
        </div>
        <div className="events-list__header-cell events-list__header-cell--actions">
          {tr('Akcje')}
        </div>
      </div>

      {/* Table Body */}
      <div className="events-list__body">
        {events.map(event => {
          const guestStats = getGuestStats(event);
          const responseRate =
            guestStats.total > 0
              ? (guestStats.accepted / guestStats.total) * 100
              : 0;
          const isMenuActive = activeMenu === event.id;
          const rowClasses = [
            'events-list__row',
            isMenuActive ? 'events-list__row--menu-open' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div
              key={event.id}
              className={rowClasses}
              onClick={() => onAction(event.id, 'view')}
            >
              {/* Title & Description */}
              <div className="events-list__cell events-list__cell--title">
                <div className="events-list__event-info">
                  <h3 className="events-list__event-title">{event.title}</h3>
                  <p className="events-list__event-description">
                    {event.description}
                  </p>
                </div>
              </div>

              {/* Date & Time */}
              <div className="events-list__cell events-list__cell--date">
                <div className="events-list__date-info">
                  <div className="events-list__date-label">
                    {getDateLabel(event)}
                  </div>
                  <div className="events-list__date-time">
                    <Clock size={14} />
                    {display.time(event.date, eventZone(event.timeZone))}
                  </div>
                  <div className="events-list__date-full">
                    {display.date(event.date, eventZone(event.timeZone))}
                  </div>
                </div>
              </div>

              {/* Location */}
              <div className="events-list__cell events-list__cell--location">
                <div className="events-list__location">
                  <MapPin size={16} />
                  <span>{event.location}</span>
                </div>
              </div>

              {/* Guests */}
              <div className="events-list__cell events-list__cell--guests">
                <div className="events-list__guests">
                  <div className="events-list__guest-count">
                    <Users size={16} />
                    <span>
                      {guestStats.accepted}/{guestStats.total}
                    </span>
                  </div>
                  {guestStats.total > 0 && (
                    <div className="events-list__response-rate">
                      <div className="events-list__progress-mini">
                        <div
                          className="events-list__progress-fill"
                          style={{ width: `${responseRate}%` }}
                        />
                      </div>
                      <span>{Math.round(responseRate)}%</span>
                    </div>
                  )}
                  {guestStats.pending > 0 && (
                    <div className="events-list__pending">
                      {tr('{{pending}} oczekuje', { pending: guestStats.pending })}
                    </div>
                  )}
                </div>
              </div>

              {/* Status */}
              <div className="events-list__cell events-list__cell--status">
                <div
                  className="events-list__status"
                  style={{
                    backgroundColor: getStatusColor(event.status),
                    color: 'white',
                  }}
                >
                  {getStatusIcon(event.status)}
                  <span>{getStatusLabel(event.status)}</span>
                </div>
              </div>

              {/* Actions */}
              <div className="events-list__cell events-list__cell--actions">
                <div className="events-list__actions">
                  <button
                    className="events-list__action-btn events-list__action-btn--view"
                    onClick={e => {
                      e.stopPropagation();
                      onAction(event.id, 'view');
                    }}
                    title={tr('Zobacz szczegóły')}
                  >
                    <Eye size={16} />
                  </button>

                  <button
                    className="events-list__action-btn events-list__action-btn--edit"
                    onClick={e => {
                      e.stopPropagation();
                      onAction(event.id, 'edit');
                    }}
                    title={tr('Edytuj')}
                  >
                    <Edit size={16} />
                  </button>

                  <div className="events-list__menu">
                    <button
                      ref={el => { menuTriggerRefs.current[event.id] = el; }}
                      className="events-list__menu-trigger"
                      onClick={e => {
                        e.stopPropagation();
                        setActiveMenu(
                          activeMenu === event.id ? null : event.id
                        );
                      }}
                    >
                      <MoreVertical size={16} />
                    </button>

                    {activeMenu === event.id && menuPosition && (
                      <div 
                        className="events-list__menu-dropdown"
                        style={{
                          position: 'fixed',
                          top: `${menuPosition.top}px`,
                          right: `${menuPosition.right}px`,
                        }}
                      >
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            handleMenuAction(event.id, 'view');
                          }}
                        >
                          <Eye size={16} />
                          {tr('Zobacz szczegóły')}
                        </button>
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            handleMenuAction(event.id, 'edit');
                          }}
                        >
                          <Edit size={16} />
                          {tr('Edytuj')}
                        </button>
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            handleMenuAction(event.id, 'duplicate');
                          }}
                        >
                          <Copy size={16} />
                          {tr('Duplikuj')}
                        </button>
                        <button
                          className="events-list__menu-delete"
                          onClick={e => {
                            e.stopPropagation();
                            handleMenuAction(event.id, 'delete');
                          }}
                        >
                          <Trash2 size={16} />
                          {tr('Usuń')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer with summary */}
      {events.length > 0 && (
        <div className="events-list__footer">
          <div className="events-list__summary">
            {trCount(events.length, ['Wyświetlono {{count}} wydarzenie', 'Wyświetlono {{count}} wydarzenia', 'Wyświetlono {{count}} wydarzeń'])}
          </div>
        </div>
      )}
    </div>
  );
};

export default EventsList;
