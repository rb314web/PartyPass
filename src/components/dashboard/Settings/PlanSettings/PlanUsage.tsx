import { useQuery } from '@tanstack/react-query';
import {
  CalendarDays,
  ContactRound,
  Gauge,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { queryKeys } from '../../../../config/queryClient';
import { ContactService } from '../../../../services/firebase/contactService';
import {
  EventService,
  summarizeEvents,
} from '../../../../services/firebase/eventService';
import {
  getPlanLimits,
  type PlanType,
} from '../../../../services/firebase/planLimitsService';
import { SectionHeading } from '../SettingsControls';

function UsageRow({
  icon: Icon,
  label,
  used,
  limit,
}: {
  icon: LucideIcon;
  label: string;
  used: number;
  limit: number;
}) {
  const unlimited = !Number.isFinite(limit);
  const percent = Math.min(100, Math.round((used / limit) * 100));
  const level = percent >= 90 ? 'danger' : percent >= 70 ? 'warning' : 'normal';

  return (
    <div className="plan-settings__usage-row">
      <div className="plan-settings__usage-label">
        <Icon size={17} aria-hidden="true" />
        {label}
      </div>
      <span>
        <strong>{used}</strong> {unlimited ? '· Bez limitu' : `/ ${limit}`}
      </span>
      {!unlimited && (
        <div
          className="plan-settings__meter"
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          aria-valuetext={`${used} z ${limit}`}
          data-level={level}
        >
          <div style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}

export function PlanUsage({
  userId,
  planType,
}: {
  userId: string;
  planType: PlanType;
}) {
  const limits = getPlanLimits(planType);
  const events = useQuery({
    queryKey: queryKeys.dashboardEvents(userId),
    enabled: !!userId,
    queryFn: () => EventService.getDashboardEvents(userId),
    select: summarizeEvents,
  });
  const contacts = useQuery({
    queryKey: queryKeys.dashboardContactCount(userId),
    enabled: !!userId,
    queryFn: () => ContactService.getContactCount(userId),
  });

  return (
    <section className="settings-card plan-settings__usage">
      <SectionHeading icon={Gauge} title="Wykorzystanie limitów" />
      {events.data && (
        <>
          <UsageRow
            icon={CalendarDays}
            label="Wydarzenia"
            used={events.data.totalEvents}
            limit={limits.events}
          />
          <UsageRow
            icon={UsersRound}
            label="Miejsca we wszystkich wydarzeniach"
            used={events.data.totalGuests}
            limit={limits.guests}
          />
        </>
      )}
      {contacts.data !== undefined && (
        <UsageRow
          icon={ContactRound}
          label="Kontakty"
          used={contacts.data}
          limit={limits.contacts}
        />
      )}
      {(events.isPending || contacts.isPending) && (
        <span role="status">Ładowanie statystyk…</span>
      )}
      {(events.isError || contacts.isError) && (
        <div className="plan-settings__retry" role="alert">
          Nie udało się pobrać wszystkich statystyk.
          <button
            type="button"
            className="pp-btn pp-btn--outline"
            onClick={() => {
              if (events.isError) void events.refetch();
              if (contacts.isError) void contacts.refetch();
            }}
          >
            Spróbuj ponownie
          </button>
        </div>
      )}
    </section>
  );
}
