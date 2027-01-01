import { tr } from '../../i18n/tr';
// pages/RSVP/RSVP.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Calendar,
  Clock,
  MapPin,
  Users,
  Shirt,
  Info,
  CheckCircle,
  XCircle,
  HelpCircle,
  ArrowLeft,
  AlertCircle,
  Loader,
  Send,
  PenLine,
  PartyPopper,
} from 'lucide-react';
import RSVPStatusOptions from '../../components/rsvp/RSVPStatusOptions';
import { useRsvpStatusOptions } from '../../components/rsvp/useRsvpStatusOptions';
import { useRsvpDeadline } from '../../hooks/useRsvpDeadline';
import AppLoader from '../../components/common/AppLoader/AppLoader';
import LanguageSwitcher from '../../components/common/LanguageSwitcher/LanguageSwitcher';
import LazyEventLocationMap from '../../components/dashboard/Events/EventDetails/EventLocationMap/LazyEventLocationMap';
import EventWeatherPanel from '../../components/common/EventWeatherPanel/EventWeatherPanel';
import { exceededRsvpLimit, RSVP_NAME_LIMIT } from '../../../functions/src/rsvpLimits';
import { ReplyChangedError, InvitationChangedError, NewRSVPService, type ClosedInvitation, type InvitationEvent } from '../../services/firebase/newRSVPService';
import { RSVPResponse, Guest, GuestStatus, PartyMember, GuestInvitationKind } from '../../types';
import RSVPEventCountdown from './RSVPEventCountdown';
import RSVPCalendarActions from './RSVPCalendarActions';
import RSVPOrganizerContact from './RSVPOrganizerContact';
import RSVPPartyAttendance from './RSVPPartyAttendance';
import {
  getInvitedSeatCount,
  getPartyDisplayLabel,
  formatMemberName,
  resolvePartyMembers,
} from '../../utils/partyInvitationUtils';
import {
  formatRsvpLocationDisplay,
  formatRsvpDeadlineLabel,
  getRsvpResponseDeadline,
} from '../../utils/rsvpEventHelpers';
import { formatAppDate } from '../../utils/locale';
import '../../components/common/LanguageSwitcher/LanguageSwitcher.scss';
import './RSVPEventCountdown.scss';
import './RSVP.scss';
import '../../components/dashboard/Events/shared/EventCover.scss';
import { resolveEventCover } from '../../constants/eventCovers';
import CookieConsent from '../../components/common/CookieConsent/CookieConsent';
import './Invitation.scss';

type RsvpSubmittedStatus = 'accepted' | 'maybe' | 'declined';

const SUBMITTED_ICON_MODIFIERS: Record<
  RsvpSubmittedStatus,
  'success' | 'warning' | 'declined'
> = {
  accepted: 'success',
  maybe: 'warning',
  declined: 'declined',
};

const SUBMITTED_SHOW_EVENT_DETAILS: Record<RsvpSubmittedStatus, boolean> = {
  accepted: true,
  maybe: true,
  declined: false,
};

const getSubmittedStatusIcon = (status: RsvpSubmittedStatus): React.ReactNode => {
  switch (status) {
    case 'accepted':
      return <PartyPopper size={36} />;
    case 'maybe':
      return <HelpCircle size={36} />;
    case 'declined':
      return <XCircle size={36} />;
  }
};

const RSVP: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  return (
    <div className="invitation-page">
      <InvitationPage key={token} />
      <CookieConsent inline />
    </div>
  );
};

const InvitationPage: React.FC = () => {
  const { t } = useTranslation();
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [guest, setGuest] = useState<Guest | null>(null);
  const [event, setEvent] = useState<InvitationEvent | null>(null);
  const { closed: deadlinePassed, checkDeadline } = useRsvpDeadline(event);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<'missingToken' | 'tokenNotFound' | 'loadFailed' | null>(null);
  const [partyChanged, setPartyChanged] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [alreadyResponded, setAlreadyResponded] = useState(false);
  const [eventPassed, setEventPassed] = useState(false);
  const [deadlineExpired, setDeadlineExpired] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [closed, setClosed] = useState<ClosedInvitation | null>(null);
  // Ostatnia zapisana odpowiedź gościa (do odznacznika) — niezależna od bieżącego wyboru w formularzu
  const [savedStatus, setSavedStatus] = useState<GuestStatus>('pending');

  // Form state
  const [selectedStatus, setSelectedStatus] = useState<GuestStatus>('pending');
  const [dietaryRestrictions, setDietaryRestrictions] = useState('');
  const [notes, setNotes] = useState('');
  const [plusOne, setPlusOne] = useState(false);
  const [plusOneDetails, setPlusOneDetails] = useState({
    firstName: '',
    lastName: '',
    dietaryRestrictions: '',
  });
  const [partyMembers, setPartyMembers] = useState<PartyMember[]>([]);
  const [invitationKind, setInvitationKind] = useState<GuestInvitationKind>('individual');
  const [invitedSeatCount, setInvitedSeatCount] = useState(1);
  const [attendingMemberIds, setAttendingMemberIds] = useState<string[]>([]);
  const [memberDietary, setMemberDietary] = useState<Record<string, string>>({});

  const isMultiSeat = invitedSeatCount > 1;
  const [unresolvedAttendance, setUnresolvedAttendance] = useState(false);

  const statusOptions = useRsvpStatusOptions();

  const statusBadge = useMemo(
    () => ({
      accepted: {
        label: t('rsvp.status.accepted.label'),
        modifier: 'accepted',
        icon: <CheckCircle size={15} />,
      },
      maybe: {
        label: t('rsvp.status.maybe.label'),
        modifier: 'maybe',
        icon: <HelpCircle size={15} />,
      },
      declined: {
        label: t('rsvp.status.declined.label'),
        modifier: 'declined',
        icon: <XCircle size={15} />,
      },
    }),
    [t]
  );

  const loadRSVPData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      setError(null);
      setDeadlineExpired(false);
      setCancelled(false);
      setClosed(null);

      if (!token) {
        setLoadError('missingToken');
        return;
      }

      const rsvpData = await NewRSVPService.getRSVPData(token);
      if (!rsvpData) {
        setLoadError('tokenNotFound');
        return;
      }

      const { eventGuest, event: eventData } = rsvpData;
      if (!eventGuest || !eventData) {
        setEvent(null);
        setGuest(null);
        setEventPassed(Boolean(rsvpData.eventPassed));
        setCancelled(Boolean(rsvpData.cancelled));
        setClosed(rsvpData.closed ?? null);
        setSavedStatus(rsvpData.closed?.status ?? 'pending');
        setDeadlineExpired(true);
        return;
      }
      const members = resolvePartyMembers(eventGuest);
      const seats = getInvitedSeatCount(eventGuest);

      setGuest({
        id: eventGuest.id,
        partyVersion: eventGuest.partyVersion ?? 0,
        replyVersion: eventGuest.replyVersion ?? 0,
        userId: eventGuest.userId,
        eventId: eventGuest.eventId,
        firstName: eventGuest.firstName,
        lastName: eventGuest.lastName,
        email: eventGuest.email,
        status: eventGuest.status,
        invitedAt: eventGuest.invitedAt,
        respondedAt: eventGuest.respondedAt,
        createdAt: eventGuest.createdAt,
        updatedAt: eventGuest.updatedAt,
        phone: eventGuest.phone,
        dietaryRestrictions: eventGuest.dietaryRestrictions,
        notes: eventGuest.notes,
        plusOne: eventGuest.plusOne,
        eventName: eventData.title,
        eventDate: eventData.date,
      });
      setEvent(eventData);
      setPartyChanged(false);
      setMemberDietary({});
      setPlusOneDetails({ firstName: '', lastName: '', dietaryRestrictions: '' });
      setPlusOne(false);
      setSelectedStatus(eventGuest.status);
      setAlreadyResponded(eventGuest.status !== 'pending');
      setNotes(eventGuest.notes ?? '');
      setDietaryRestrictions(eventGuest.dietaryRestrictions ?? '');
      setPartyMembers(members);
      setInvitationKind(eventGuest.invitationKind || (seats > 1 ? 'couple' : 'individual'));
      setInvitedSeatCount(seats);
      setSavedStatus(eventGuest.status);

      const knownIds = members.map(m => m.id);
      const selected = knownIds.filter(id => eventGuest.attendingMemberIds?.includes(id));
      const count = eventGuest.attendingCount;
      const unresolved = (eventGuest.status === 'accepted' || eventGuest.status === 'maybe')
        && seats > 1 && count !== undefined && count > 0 && count < seats && selected.length !== count;
      setUnresolvedAttendance(unresolved);
      const defaultAttending = unresolved ? [] : selected.length ? selected : knownIds;

      if (eventGuest.status !== 'pending') {
        setAttendingMemberIds(
          eventGuest.status === 'declined' ? [] : defaultAttending
        );
      } else {
        setAttendingMemberIds(members.map(m => m.id));
      }
    } catch {
      setLoadError('loadFailed');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadRSVPData();
  }, [loadRSVPData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!token || !guest || partyChanged || submitting || selectedStatus === 'pending' || checkDeadline()) return;

    if (
      isMultiSeat &&
      (selectedStatus === 'accepted' || selectedStatus === 'maybe') &&
      attendingMemberIds.length === 0
    ) {
      setError(t('rsvp.form.partySelectOne'));
      return;
    }

    try {
      setSubmitting(true);
      setError(null);

      const response: RSVPResponse = {
        partyVersion: guest.partyVersion,
        replyVersion: guest.replyVersion,
        status: selectedStatus,
        ...(selectedStatus === 'declined' ? {} : isMultiSeat
          ? { groupDietary: dietaryRestrictions.trim() }
          : { dietaryRestrictions: dietaryRestrictions.trim() }),
        notes: notes.trim(),
        plusOne:
          selectedStatus === 'accepted' && !isMultiSeat ? plusOne : false,
        plusOneDetails:
          selectedStatus === 'accepted' && !isMultiSeat && plusOne
            ? plusOneDetails
            : undefined,
        attendingMemberIds:
          isMultiSeat &&
          (selectedStatus === 'accepted' || selectedStatus === 'maybe')
            ? attendingMemberIds
            : undefined,
        memberDietary:
          isMultiSeat &&
          (selectedStatus === 'accepted' || selectedStatus === 'maybe')
            ? Object.fromEntries(
                Object.entries(memberDietary).filter(([id]) => attendingMemberIds.includes(id))
              )
            : undefined,
      };

      const limit = exceededRsvpLimit(response);
      if (limit) {
        setError(t('rsvp.errors.textTooLong', { limit }));
        return;
      }
      await NewRSVPService.processRSVPResponse(token, response);
      setSavedStatus(selectedStatus);
      setAlreadyResponded(true);
      setSubmitted(true);
    } catch (err: any) {
      if (err instanceof ReplyChangedError) {
        setPartyChanged(true);
        setError(t('rsvp.errors.replyChanged'));
        return;
      }
      if (err instanceof InvitationChangedError) {
        setPartyChanged(true);
        setError(t('rsvp.errors.partyChanged'));
        return;
      }
      console.error('Błąd podczas wysyłania odpowiedzi:', err);
      setError(err.message || t('rsvp.errors.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const formatFullDate = (date: Date) =>
    formatAppDate(date, {
      timeZone: (event ?? closed)?.timeZone || 'Europe/Warsaw',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  const formatTime = (date: Date) =>
    formatAppDate(date, {
      timeZone: (event ?? closed)?.timeZone || 'Europe/Warsaw',
      hour: '2-digit',
      minute: '2-digit',
    });

  const renderStateEventBlock = (eventData: Pick<InvitationEvent, 'title' | 'date' | 'location'>) => {
    const location = eventData.location
      ? formatRsvpLocationDisplay(eventData.location, { maxLength: 48 })
      : null;

    return (
      <div className="rsvp-state-card__event">
        <h3>{eventData.title}</h3>
        <ul className="rsvp-state-card__meta">
          <li className="rsvp-state-card__meta-item">
            <Calendar size={16} aria-hidden="true" />
            <span>
              {formatFullDate(eventData.date)}, {formatTime(eventData.date)}
            </span>
          </li>
          {location?.primary && (
            <li className="rsvp-state-card__meta-item">
              <MapPin size={16} aria-hidden="true" />
              <span title={location.full}>{location.primary}</span>
            </li>
          )}
        </ul>
      </div>
    );
  };

  const renderStateCardHead = (
    icon: React.ReactNode,
    iconModifier: string,
    title: string,
    message?: string
  ) => (
    <div className="rsvp-state-card__head">
      <div className={`rsvp-state-card__icon rsvp-state-card__icon--${iconModifier}`}>
        {icon}
      </div>
      <div className="rsvp-state-card__intro">
        <h2>{title}</h2>
        {message && <p>{message}</p>}
      </div>
    </div>
  );

  if (loading) {
    return <AppLoader />;
  }

  if (loadError) {
    return (
      <div className="rsvp rsvp--state">
        <div className="rsvp-state-card">
          {renderStateCardHead(
            <AlertCircle size={32} />,
            'error',
            loadError === 'loadFailed' ? t('rsvp.errors.genericTitle') : t('rsvp.notFound.title'),
            t(`rsvp.errors.${loadError}`)
          )}
          <div className="rsvp-state-card__actions">
            {loadError === 'loadFailed' && (
              <button
                type="button"
                className="rsvp-btn rsvp-btn--primary"
                onClick={() => void loadRSVPData()}
              >
                {t('rsvp.errors.retry')}
              </button>
            )}
            <button className="rsvp-btn rsvp-btn--ghost" onClick={() => navigate('/')}>
              <ArrowLeft size={18} />
              {t('common.backToHome')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (submitted) {
    const submittedStatus: RsvpSubmittedStatus =
      selectedStatus === 'accepted' ||
      selectedStatus === 'maybe' ||
      selectedStatus === 'declined'
        ? selectedStatus
        : 'accepted';
    const guestDisplayName = guest && !deadlinePassed
      ? getPartyDisplayLabel({
          ...guest,
          partyMembers,
          invitedSeatCount,
          invitationKind,
        }) || guest.firstName?.trim()
      : undefined;
    const submittedCopy = {
      iconModifier: SUBMITTED_ICON_MODIFIERS[submittedStatus],
      showEventDetails: SUBMITTED_SHOW_EVENT_DETAILS[submittedStatus],
      title: guestDisplayName
        ? t(`rsvp.submitted.${submittedStatus}.titleWithName`, {
            name: guestDisplayName,
          })
        : t(`rsvp.submitted.${submittedStatus}.title`),
      message: t(`rsvp.submitted.${submittedStatus}.message`),
    };
    const { date: responseDeadline } = event
      ? getRsvpResponseDeadline(event)
      : { date: new Date() };
    const deadlineLabel = formatRsvpDeadlineLabel(responseDeadline, event?.timeZone);

    return (
      <div className="rsvp rsvp--state">
        <div className="rsvp-state-card">
          {event && (
            <div
              aria-hidden="true"
              className="invite-confirmation event-cover"
              data-pattern={resolveEventCover(guest?.eventId || '', event.coverPattern)}
            />
          )}
          {renderStateCardHead(
            getSubmittedStatusIcon(submittedStatus),
            submittedCopy.iconModifier,
            submittedCopy.title,
            submittedCopy.message
          )}

          {submittedCopy.showEventDetails && event && !deadlinePassed && renderStateEventBlock(event)}

          {event && !deadlinePassed && (
            <p className="rsvp-state-card__hint rsvp-state-card__hint--deadline">
              <Clock size={16} aria-hidden="true" />
              <span>{t('rsvp.submitted.changeResponseHint', { deadline: deadlineLabel })}</span>
            </p>
          )}

          {event && deadlinePassed && (
            <p className="rsvp-state-card__hint">
              {t('rsvp.form.deadlineHint.passed')}
            </p>
          )}

          <div className="rsvp-state-card__actions">
            {!deadlinePassed && (
              <button
                type="button"
                className="rsvp-btn rsvp-btn--primary"
                onClick={() => {
                  setSubmitted(false);
                  setAlreadyResponded(true);
                  void loadRSVPData();
                }}
              >
                <PenLine size={18} />
                {t('rsvp.submitted.changeResponse')}
              </button>
            )}
            <button
              type="button"
              className="rsvp-btn rsvp-btn--ghost"
              onClick={() => navigate('/')}
            >
              <ArrowLeft size={18} />
              {t('common.backToHome')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (deadlineExpired || (deadlinePassed && !submitting)) {
    const eventHasPassed = event ? event.date.getTime() <= Date.now() : eventPassed;
    const reason = cancelled
      ? 'cancelled'
      : eventHasPassed
        ? 'eventPassed'
        : 'rsvpDeadlinePassed';
    const details = eventHasPassed ? null : (event ?? closed);
    return (
      <div className="rsvp rsvp--state">
        <div className="rsvp-state-card">
          {renderStateCardHead(
            cancelled ? (
              <XCircle size={32} />
            ) : eventHasPassed ? (
              <Calendar size={32} />
            ) : (
              <Clock size={32} />
            ),
            cancelled ? 'declined' : 'info',
            t(`rsvp.deadlineExpired.${reason}.title`),
            t(`rsvp.deadlineExpired.${reason}.body`)
          )}

          {details && renderStateEventBlock(details)}

          {!cancelled && savedStatus !== 'pending' && (
            <p className="rsvp-state-card__hint">
              {t('rsvp.deadlineExpired.lastResponse', {
                status: statusBadge[savedStatus].label,
              })}
            </p>
          )}

          <p className="rsvp-state-card__hint">
            {t(`rsvp.deadlineExpired.${reason}.hint`)}
            {[details?.organizerEmail, details?.organizerPhone]
              .filter((contact): contact is string => Boolean(contact))
              .map(contact => (
                <React.Fragment key={contact}>
                  {' '}
                  <a
                    href={
                      contact.includes('@')
                        ? `mailto:${contact}`
                        : `tel:${contact.replace(/[^+\d]/g, '')}`
                    }
                  >
                    {contact}
                  </a>
                </React.Fragment>
              ))}
          </p>

          <div className="rsvp-state-card__actions">
            <button
              type="button"
              className="rsvp-btn rsvp-btn--ghost"
              onClick={() => navigate('/')}
            >
              <ArrowLeft size={18} />
              {t('common.backToHome')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!guest || !event) {
    return (
      <div className="rsvp rsvp--state">
        <div className="rsvp-state-card">
          {renderStateCardHead(
            <AlertCircle size={32} />,
            'error',
            t('rsvp.notFound.title'),
            t('rsvp.notFound.body')
          )}
        </div>
      </div>
    );
  }

  const initials =
    isMultiSeat && partyMembers.length > 1
      ? partyMembers
          .slice(0, 2)
          .map(member => member.firstName?.[0] ?? member.lastName?.[0] ?? '')
          .join('')
          .toUpperCase()
      : `${guest.firstName?.[0] ?? ''}${guest.lastName?.[0] ?? ''}`.trim().toUpperCase();
  const formatHeroWhen = (date: Date) => {
    const day = formatAppDate(date, {
      timeZone: event?.timeZone || 'Europe/Warsaw',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return `${day} · ${formatTime(date)}`;
  };

  // Termin na zmianę odpowiedzi
  const { date: responseDeadline } = getRsvpResponseDeadline(event);
  const deadlineLabel = formatRsvpDeadlineLabel(responseDeadline, event?.timeZone);
  const savedBadge =
    savedStatus !== 'pending' ? statusBadge[savedStatus] : null;

  const invitationLabel =
    getPartyDisplayLabel({
      ...guest,
      partyMembers,
      invitedSeatCount,
      invitationKind,
    }) || `${guest.firstName} ${guest.lastName}`.trim();

  const handleToggleMember = (memberId: string, checked: boolean) => {
    if (!checked) {
      setMemberDietary(previous => {
        const next = { ...previous };
        delete next[memberId];
        return next;
      });
    }
    setAttendingMemberIds(prev => {
      if (checked) return [...new Set([...prev, memberId])];
      return prev.filter(id => id !== memberId);
    });
  };

  const calendarEvent = {
    title: event.title,
    description: event.description,
    location: event.location,
    date: event.date,
  };

  const heroLocation = event.location
    ? formatRsvpLocationDisplay(event.location, { maxLength: 40 })
    : null;

  const hasOrganizerContact =
    Boolean(event.organizerEmail?.trim()) ||
    Boolean(event.organizerPhone?.trim());
  const hasExtraDetails = Boolean(event.dresscode || event.additionalInfo);

  return (
    <div className="rsvp">
      <main className="rsvp__shell" id="main-content">
        <header className="invite-bar">
          <div><img src="/favicon.svg" height="32" width="32" alt="" />{tr('Party')}<span>{tr('Pass')}</span></div>
          <LanguageSwitcher compact />
        </header>
        <section
          className="invite-pass__art event-cover"
          data-pattern={resolveEventCover(guest.eventId || '', event.coverPattern)}
          aria-labelledby="invite-title"
        >
          <div className="invite-pass__heading">
            <div className="invite-pass__badges">
              <span className="invite-pass__label">
                <PartyPopper size={16} aria-hidden="true" />
                {t('rsvp.common.invitation')}
              </span>
              <RSVPEventCountdown eventDate={event.date} compact announce={false} />
            </div>
            <h1 id="invite-title">{event.title}</h1>
            <time dateTime={event.date.toISOString()}>
              <Calendar size={18} aria-hidden="true" />
              {formatHeroWhen(event.date)}
            </time>
          </div>
          <div className="invite-pass__ticket" aria-hidden="true">
            <div>
              <span>{formatAppDate(event.date, { timeZone: event.timeZone || 'Europe/Warsaw', month: 'long' })}</span>
              <strong>{formatAppDate(event.date, { timeZone: event.timeZone || 'Europe/Warsaw', day: '2-digit' })}</strong>
              <span>{formatTime(event.date)}</span>
            </div>
            <i />
          </div>
        </section>
        {(heroLocation || event.description) && (
          <section className="invite-pass">
            {heroLocation && (
              <div className="invite-pass__venue">
                <div className="invite-pass__place">
                  <MapPin size={21} aria-hidden="true" />
                  <div>
                    <h2>{t('rsvp.eventDetails.location')}</h2>
                    <p>{heroLocation.full}</p>
                  </div>
                </div>
                <div
                  className="rsvp-location__map invite-pass__map"
                  role="region"
                  aria-label={t('rsvp.eventDetails.location')}
                >
                  <LazyEventLocationMap
                    location={event.location}
                    latitude={event.latitude}
                    longitude={event.longitude}
                    themeMode="class"
                  />
                </div>
              </div>
            )}
            {event.description && <p className="invite-pass__description">{event.description}</p>}
          </section>
        )}
        <aside className="rsvp__aside">
          <form className="rsvp-form-card" onSubmit={handleSubmit}>
            <div className="rsvp-form-card__guest">
              <div className="rsvp-avatar" aria-hidden="true">
                {initials || <Users size={20} />}
              </div>
              <div className="rsvp-form-card__guest-text">
                <span className="rsvp-form-card__guest-label">
                  {t('rsvp.common.invitationFor')}
                </span>
                {isMultiSeat && partyMembers.length > 1 ? (
                  <div className="rsvp-form-card__guest-names">
                    {partyMembers.map(member => {
                      const name = formatMemberName(member);
                      if (!name) return null;

                      return (
                        <span key={member.id} className="rsvp-form-card__guest-name">
                          {name}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <span className="rsvp-form-card__guest-name">
                    {invitationLabel}
                  </span>
                )}
                {guest.email && (
                  <span className="rsvp-form-card__guest-email">
                    {guest.email}
                  </span>
                )}
              </div>
              {savedBadge && (
                <span
                  className={`rsvp-status-badge rsvp-status-badge--${savedBadge.modifier}`}
                >
                  {savedBadge.icon}
                  {savedBadge.label}
                </span>
              )}
            </div>

            {alreadyResponded && (
              <div className="rsvp-form-card__note">
                <Info size={16} />
                <span>
                  {t('rsvp.form.responseSavedHint', { deadline: deadlineLabel })}
                </span>
              </div>
            )}

            <div className="rsvp-form-card__body">
              <div>
                <h2 className="rsvp-form-card__title">{t('rsvp.form.willYouAttend')}</h2>
                {!alreadyResponded && (
                  <p className="rsvp-form-card__note">
                    {t(event.requireRSVP ? 'rsvp.form.responseRequired' : 'rsvp.form.responseOptional')}
                  </p>
                )}
              </div>

              <RSVPStatusOptions
                options={statusOptions}
                selectedValue={selectedStatus === 'pending' ? null : selectedStatus}
                interactive
                radioName="status"
                onSelect={value => setSelectedStatus(value as GuestStatus)}
              />

              {(selectedStatus === 'accepted' || selectedStatus === 'maybe') && (
                <div className="rsvp-form-card__extra">
                  {unresolvedAttendance && !attendingMemberIds.length && (
                    <p role="status">{t('rsvp.form.unknownAttendee')}</p>
                  )}
                  {isMultiSeat && (
                      <RSVPPartyAttendance
                        members={partyMembers}
                        invitationKind={invitationKind}
                        attendingMemberIds={attendingMemberIds}
                        memberDietary={memberDietary}
                        onToggleMember={handleToggleMember}
                        onDietaryChange={(memberId, value) =>
                          setMemberDietary(prev => ({
                            ...prev,
                            [memberId]: value,
                          }))
                        }
                        disabled={deadlinePassed}
                      />
                    )}

                  {selectedStatus === 'accepted' && !isMultiSeat && event.allowPlusOne && (
                    <div className="rsvp-field">
                      <label className="rsvp-switch">
                        <input
                          type="checkbox"
                          checked={plusOne}
                          onChange={e => setPlusOne(e.target.checked)}
                        />
                        <span className="rsvp-switch__track" aria-hidden="true">
                          <span className="rsvp-switch__thumb" />
                        </span>
                        <span className="rsvp-switch__label">
                          {t('rsvp.form.plusOne')}
                        </span>
                      </label>

                      {plusOne && (
                        <div className="rsvp-plus-one">
                          <small id="companion-name-limit">
                            {t('rsvp.form.placeholders.nameLimit', { limit: RSVP_NAME_LIMIT })}
                          </small>
                          <div className="rsvp-plus-one__row">
                            <input
                              type="text"
                              className="rsvp-input"
                              placeholder={t('rsvp.form.placeholders.firstName')}
                              aria-describedby="companion-name-limit"
                              value={plusOneDetails.firstName}
                              onChange={e =>
                                setPlusOneDetails(prev => ({
                                  ...prev,
                                  firstName: e.target.value,
                                }))
                              }
                            />
                            <input
                              type="text"
                              className="rsvp-input"
                              placeholder={t('rsvp.form.placeholders.lastName')}
                              aria-describedby="companion-name-limit"
                              value={plusOneDetails.lastName}
                              onChange={e =>
                                setPlusOneDetails(prev => ({
                                  ...prev,
                                  lastName: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <input
                            type="text"
                            className="rsvp-input"
                            placeholder={t('rsvp.form.placeholders.plusOneDietary')}
                            value={plusOneDetails.dietaryRestrictions}
                            onChange={e =>
                              setPlusOneDetails(prev => ({
                                ...prev,
                                dietaryRestrictions: e.target.value,
                              }))
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="rsvp-field">
                    <label className="rsvp-label" htmlFor="invite-diet">
                      {t(isMultiSeat ? 'rsvp.form.labels.groupDietary' : 'rsvp.form.labels.dietaryRestrictions')}
                    </label>
                    <input
                      type="text"
                      className="rsvp-input"
                      placeholder={t('rsvp.form.placeholders.dietaryRestrictions')}
                      id="invite-diet"
                      value={dietaryRestrictions}
                      onChange={e => setDietaryRestrictions(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="rsvp-field">
                <label className="rsvp-label" htmlFor="invite-notes">{t('rsvp.form.labels.notes')}</label>
                <textarea
                  className="rsvp-input rsvp-input--textarea"
                  placeholder={t('rsvp.form.placeholders.notes')}
                  id="invite-notes"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  rows={3}
                />
              </div>
            </div>

            <div className="rsvp-form-card__footer">
              {error && (
                <div className="rsvp-alert" role="alert">
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}
              {partyChanged && (
                <button
                  type="button"
                  className="rsvp-btn rsvp-btn--ghost"
                  onClick={() => void loadRSVPData()}
                >
                  {t('rsvp.errors.refreshParty')}
                </button>
              )}

              <button
                type="submit"
                className="rsvp-btn rsvp-btn--primary"
                disabled={partyChanged || submitting || selectedStatus === 'pending' || deadlinePassed}
              >
                {submitting ? (
                  <>
                    <Loader className="rsvp-spin" size={20} />
                    {t('rsvp.form.submit.sending')}
                  </>
                ) : (
                  <>
                    <Send size={18} />
                    {alreadyResponded
                      ? t('rsvp.form.submit.saveChange')
                      : t('rsvp.form.submit.sendResponse')}
                  </>
                )}
              </button>
              <p className="rsvp-form-card__hint">
                {deadlinePassed
                  ? t('rsvp.form.deadlineHint.passed')
                  : t('rsvp.form.deadlineHint.active', { deadline: deadlineLabel })}
              </p>
              <p className="rsvp-form-card__hint">
                {t('rsvp.form.privacy')}{' '}
                <a href="/rodo" target="_blank" rel="noopener noreferrer">
                  {t('rsvp.form.privacyLink')}
                </a>
              </p>
            </div>
          </form>
        </aside>

        <div className="rsvp__main">
          <section className="rsvp-card rsvp-card--plan">
            <h2 className="rsvp-card__title">{t('rsvp.eventDetails.getReady')}</h2>
            <RSVPCalendarActions event={calendarEvent} embedded />
            {event.location && (
              <>
                <div className="rsvp-card__divider" />
                <h3 className="rsvp-card__subtitle">{t('rsvp.eventDetails.weatherAndAttire')}</h3>
                <EventWeatherPanel
                  variant="rsvp"
                  showPackingTips
                  showLocation={false}
                  location={event.location}
                  latitude={event.latitude}
                  longitude={event.longitude}
                  eventDate={event.date}
                />
              </>
            )}
          </section>

          {hasExtraDetails && (
            <section className="rsvp-card">
              <h2 className="rsvp-card__title">{t('rsvp.eventDetails.details')}</h2>
              <ul className="rsvp-details">
                {event.dresscode && (
                  <li className="rsvp-details__item">
                    <span className="rsvp-details__icon">
                      <Shirt size={18} />
                    </span>
                    <div>
                      <span className="rsvp-details__label">
                        {t('rsvp.eventDetails.dressCode')}
                      </span>
                      <p className="rsvp-details__value">{event.dresscode}</p>
                    </div>
                  </li>
                )}

                {event.additionalInfo && (
                  <li className="rsvp-details__item">
                    <span className="rsvp-details__icon">
                      <Info size={18} />
                    </span>
                    <div>
                      <span className="rsvp-details__label">
                        {t('rsvp.eventDetails.additionalInfo')}
                      </span>
                      <p className="rsvp-details__value">
                        {event.additionalInfo}
                      </p>
                    </div>
                  </li>
                )}
              </ul>
            </section>
          )}

          {hasOrganizerContact && (
            <section className="rsvp-card rsvp-card--contact">
              <h2 className="rsvp-card__title">{t('rsvp.eventDetails.haveQuestion')}</h2>
              <RSVPOrganizerContact
                organizerEmail={event.organizerEmail}
                organizerPhone={event.organizerPhone}
                eventTitle={event.title}
              />
            </section>
          )}
        </div>
      </main>
    </div>
  );
};

export default RSVP;
