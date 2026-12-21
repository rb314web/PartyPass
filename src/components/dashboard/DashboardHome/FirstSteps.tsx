import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarPlus,
  Check,
  PartyPopper,
  Send,
  Users,
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import type { User, Event } from '../../../types';
import './FirstSteps.scss';

type Props = { user: User; event: Event | null; hasContacts: boolean };

export default function FirstSteps({ user, event, hasContacts }: Props) {
  const { t } = useTranslation();
  const { updateProfile } = useAuth();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const hasGuests = Boolean(event?.guestCount);
  const hasResponse = Boolean(
    event?.acceptedCount || event?.declinedCount || event?.maybeCount
  );
  const sent = useQuery({
    queryKey: ['dashboard', 'firstInvitation', user.id, event?.id],
    enabled: Boolean(user.showOnboarding && event && hasGuests && !hasResponse),
    queryFn: async () => {
      const { InvitationService } = await import(
        '../../../services/firebase/invitationService'
      );
      return InvitationService.hasSentInvitation(user.id, event!.id);
    },
    staleTime: 0,
    retry: 1,
  });
  const steps = ['create', 'guests', 'invite', 'done'] as const;
  const icons = [CalendarPlus, Users, Send];
  const index = !event ? 0 : !hasGuests ? 1 : hasResponse || sent.data ? 3 : 2;
  const current = steps[index];
  const complete = index === 3;
  const checking = index === 2 && sent.isPending;
  const toggle = async () => {
    setSaving(true);
    setFailed(false);
    try {
      await updateProfile({ showOnboarding: !user.showOnboarding });
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  const error = failed && <span role="alert">{t('firstSteps.saveError')}</span>;
  if (!user.showOnboarding)
    return (
      <div className="first-steps-toggle">
        <button type="button" disabled={saving} onClick={toggle}>
          <PartyPopper size={16} aria-hidden />
          {t('firstSteps.resume')}
        </button>
        {error}
      </div>
    );
  const eventPath = '/dashboard/events/' + event?.id;
  return (
    <section className="first-steps" aria-labelledby="guide-title">
      <div className="first-steps__intro">
        <div className="first-steps__meta">
          <span>
            <PartyPopper size={17} aria-hidden />
            {t('firstSteps.label')}
          </span>
          <button type="button" disabled={saving} onClick={toggle}>
            {t(complete ? 'firstSteps.finish' : 'firstSteps.skip')}
          </button>
        </div>
        <h2 id="guide-title">{t('firstSteps.' + current + '.title')}</h2>
        <p>{t('firstSteps.' + current + '.hint', { name: event?.title })}</p>
        {error}
        {checking ? (
          <span role="status">{t('firstSteps.checking')}</span>
        ) : (
          <Link
            to={event ? eventPath : '/dashboard/events/create'}
            state={{
              firstSteps: !event
                ? true
                : complete
                  ? null
                  : index === 2
                    ? 'invite'
                    : hasContacts
                      ? 'contacts'
                      : 'guest',
            }}
          >
            {t('firstSteps.' + current + '.action')}{' '}
            <ArrowRight size={17} aria-hidden />
          </Link>
        )}
        {sent.isError && index === 2 && (
          <p role="alert">{t('firstSteps.checkError')}</p>
        )}
      </div>
      <div className="first-steps__progress">
        <strong>{t('firstSteps.progress', { count: index })}</strong>
        <progress value={index} max={3} aria-label={t('firstSteps.label')} />
        <ol>
          {icons.map((Icon, i) => (
            <li
              key={steps[i]}
              aria-current={index === i ? 'step' : undefined}
              className={index > i ? 'is-done' : ''}
            >
              <span>
                {index > i ? (
                  <Check size={18} aria-label={t('firstSteps.completed')} />
                ) : (
                  <Icon size={18} aria-hidden />
                )}
              </span>
              {t('firstSteps.' + steps[i] + '.action')}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
