import { tr } from '../../../../i18n/tr';
import React from 'react';
import { Users, CheckCircle, Clock, HelpCircle, XCircle } from 'lucide-react';
import type { EventRsvpCounts } from '../../../../utils/partyInvitationUtils';

interface EventStatsPanelProps {
  maxGuests: number;
  stats: EventRsvpCounts;
  expectedAttendance: number;
  invitationCount: number;
  filter: string;
  onFilter: (status: string) => void;
}

export default function EventStatsPanel({
  maxGuests,
  stats,
  expectedAttendance,
  invitationCount,
  filter,
  onFilter,
}: EventStatsPanelProps) {
  const { guestCount, acceptedCount, pendingCount, declinedCount, maybeCount } =
    stats;
  const responses = [
    {
      key: 'accepted',
      icon: CheckCircle,
      label: tr('Potwierdzeni'),
      value: acceptedCount,
      color: '#24c39b',
    },
    {
      key: 'pending',
      icon: Clock,
      label: tr('Oczekujący'),
      value: pendingCount,
      color: '#f4b64d',
    },
    {
      key: 'maybe',
      icon: HelpCircle,
      label: tr('Niezdecydowani'),
      value: maybeCount,
      color: '#9082ff',
    },
    {
      key: 'declined',
      icon: XCircle,
      label: tr('Odmówili'),
      value: declinedCount,
      color: '#f47289',
    },
  ];
  const rate = guestCount
    ? Math.round((100 * (guestCount - pendingCount)) / guestCount)
    : 0;
  return (
    <section className="occasion-panel occasion-rsvp">
      <div className="occasion-rsvp-head">
        <h2>
          <Users size={18} />
          {tr('Odpowiedzi RSVP')}
        </h2>
        <span>
          {tr('Odpowiedziało')} <strong>{rate}%</strong>
        </span>
      </div>
      <div className="occasion-track" aria-hidden="true">
        {responses.map(
          ({ key, value, color }) =>
            value > 0 && (
              <span
                key={key}
                style={{
                  width: (100 * value) / Math.max(guestCount, 1) + '%',
                  background: color,
                }}
              />
            )
        )}
      </div>
      <div className="occasion-breakdown">
        {responses.map(({ key, label, icon: Icon, value, color }) => (
          <button
            type="button"
            key={key}
            aria-pressed={filter === key}
            title={tr('Filtruj listę gości: ') + label}
            onClick={() => onFilter(filter === key ? 'all' : key)}
          >
            <Icon size={18} color={color} />
            <strong>{value}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <dl className="occasion-capacity">
        <div>
          <dt>{tr('Zajęte miejsca')}</dt>
          <dd>
            {guestCount} / {maxGuests}
          </dd>
        </div>
        <div>
          <dt>{tr('Wolne miejsca')}</dt>
          <dd>{Math.max(0, maxGuests - guestCount)}</dd>
        </div>
        <div>
          <dt>{tr('Spodziewani goście')}</dt>
          <dd>{expectedAttendance}</dd>
        </div>
        <div>
          <dt>{tr('Zaproszenia')}</dt>
          <dd>{invitationCount}</dd>
        </div>
      </dl>
    </section>
  );
}
