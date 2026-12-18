import React, { useState, useEffect } from 'react';
import { CalendarPlus, X, AlertCircle } from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import { availableSeats, planInvitations } from '../invitationPlan';
import { getPlanLimits } from '../../../../services/firebase/planLimitsService';
import { loadEvents as fetchEvents } from '../directory';
import { EventGuestService } from '../../../../services/firebase/eventGuestService';
import { Contact, Event } from '../../../../types';
import Modal from '../../../common/Modal/Modal';
import '../ContactDialogs.scss';
import './AddContactToEvent.scss';

interface AddContactToEventProps {
  open: boolean;
  onClose: () => void;
  contact: Contact;
  availableEvents?: Event[];
  group?: Contact[];
  onPartial?: (failed: Contact[], eventId: string) => void;
  history?: Map<string, Event[]>;
  onSuccess: (summary: string, eventId: string) => void;
}

const INVITATION_OPTIONS: {
  value: 'individual' | 'couple' | 'individual_with_companion';
  label: string;
  hint: string;
}[] = [
  {
    value: 'individual',
    label: 'Jedna osoba',
    hint: '1 miejsce',
  },
  {
    value: 'couple',
    label: 'Para',
    hint: '2 miejsca dla pary',
  },
  {
    value: 'individual_with_companion',
    label: 'Z osobą towarzyszącą',
    hint: '2 miejsca dla gościa i osoby towarzyszącej',
  },
];

const AddContactToEvent: React.FC<AddContactToEventProps> = ({
  open,
  onClose,
  contact,
  availableEvents,
  group,
  onPartial,
  history,
  onSuccess,
}) => {
  const { user } = useAuth();
  const [send, setSend] = useState(false);
  const [locked, setLocked] = useState(false);
  const [progress, setProgress] = useState(0);
  const [report, setReport] = useState('');
  const [remaining, setRemaining] = useState(group);
  const [events, setEvents] = useState<Event[]>([]);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    eventSpecificNotes: '',
    invitationKind: 'individual' as
      | 'individual'
      | 'couple'
      | 'individual_with_companion',
    plusOneDetails: {
      firstName: '',
      lastName: '',
      dietaryRestrictions: '',
    },
  });

  useEffect(() => {
    const loadEvents = async () => {
      if (!user?.id || !open) return;

      setLoadingEvents(true);
      try {
        const result = availableEvents ?? (await fetchEvents(user.id));
        setEvents(result.filter(event => event.status === 'active'));
      } catch (err: any) {
        setError('Błąd podczas ładowania wydarzeń');
        console.error('Error loading events:', err);
      } finally {
        setLoadingEvents(false);
      }
    };

    loadEvents();
  }, [user?.id, open, availableEvents]);

  const selected = events.find(event => event.id === selectedEventId);
  const quota = Math.max(
    0,
    getPlanLimits(user?.planType).guests -
      (availableEvents ?? events).reduce(
        (sum, event) => sum + (event.guestCount || 0),
        0
      )
  );
  const plan = planInvitations(
    remaining ?? [contact],
    selected,
    history,
    formData.invitationKind,
    quota
  );
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !selected || plan.problem || !user?.id) return;
    const failed: Contact[] = [];
    const failures: string[] = [];
    const deliveryErrors: string[] = [];
    let sent = 0;
    setLoading(true);
    setError(null);
    setProgress(0);
    for (const [index, c] of plan.guests.entries()) {
      try {
        const guest = await EventGuestService.addContactToEvent(
          selected.id,
          c.id,
          {
            contactId: c.id,
            eventSpecificNotes: formData.eventSpecificNotes,
            invitationKind: formData.invitationKind,
            plusOneType:
              formData.invitationKind === 'individual' ? 'none' : 'withDetails',
            plusOneDetails:
              formData.invitationKind === 'individual'
                ? undefined
                : formData.plusOneDetails,
          },
          user.id
        );
        if (send) {
          try {
            const { sendContactInvitation } = await import(
              '../sendContactInvitation'
            );
            await sendContactInvitation(guest, selected);
            sent++;
          } catch {
            deliveryErrors.push(c.email);
          }
        }
      } catch (err) {
        failed.push(c);
        failures.push(
          c.firstName +
            ' ' +
            c.lastName +
            ' — ' +
            (err instanceof Error ? err.message : 'Błąd zapisu')
        );
      }
      setProgress(index + 1);
    }
    const added = plan.guests.length - failed.length;
    const summary = [
      report,
      'Dodano: ' + added + '.',
      plan.skipped ? 'Już na liście: ' + plan.skipped + '.' : '',
      send ? 'Wysłano e-mail: ' + sent + '.' : '',
      deliveryErrors.length
        ? 'Nie potwierdzono wysyłki do: ' +
          deliveryErrors.join(', ') +
          '. Sprawdź historię wysyłki w wydarzeniu.'
        : '',
    ]
      .filter(Boolean)
      .join(' ');
    setLoading(false);
    if (failed.length) {
      if (remaining) {
        setRemaining(failed);
        if (added) setLocked(true);
        onPartial?.(failed, selected.id);
      }
      setReport(summary);
      setError(failures.join(' · '));
      return;
    }
    onSuccess(summary, selected.id);
    onClose();
  };

  const handleClose = () => {
    if (!loading) {
      onClose();
      setError(null);
    }
  };

  if (!open) return null;

  const initials =
    `${contact.firstName?.[0] ?? ''}${contact.lastName?.[0] ?? ''}`
      .trim()
      .toUpperCase();

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={
        remaining
          ? 'Dodaj kontakty do wydarzenia'
          : 'Dodaj kontakt do wydarzenia'
      }
      icon={<CalendarPlus size={24} />}
      size="md"
      closeDisabled={loading}
      footer={
        <>
          <button
            type="button"
            className="pp-btn pp-btn--outline"
            onClick={handleClose}
            disabled={loading}
          >
            Anuluj
          </button>
          <button
            type="submit"
            form="add-contact-to-event-form"
            className="pp-btn pp-btn--primary"
            disabled={loading || !!plan.problem}
          >
            {loading
              ? `Zapisywanie ${progress}/${plan.guests.length}`
              : send
                ? 'Dodaj i wyślij e-mail'
                : locked
                  ? 'Ponów dodawanie'
                  : 'Dodaj do wydarzenia'}
          </button>
        </>
      }
    >
      <form id="add-contact-to-event-form" onSubmit={handleSubmit}>
        <div className="add-contact-event__content">
          {error && (
            <div
              role="alert"
              className="pp-form-alert pp-form-alert--error add-contact-event__error"
            >
              <AlertCircle size={18} />
              <span>{error}</span>
              <button
                type="button"
                className="add-contact-event__error-close"
                onClick={() => setError(null)}
                aria-label="Zamknij błąd"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {remaining ? (
            <details className="add-contact-event__group">
              <summary>Osobne zaproszenia ({remaining.length})</summary>
              <p>
                {remaining.map(c => c.firstName + ' ' + c.lastName).join(', ')}
              </p>
            </details>
          ) : (
            <div className="add-contact-event__contact-card">
              <div className="add-contact-event__contact-avatar">
                {initials || '?'}
              </div>
              <div className="add-contact-event__contact-info">
                <span className="add-contact-event__contact-name">
                  {contact.firstName} {contact.lastName}
                </span>
                {contact.email && (
                  <span className="add-contact-event__contact-email">
                    {contact.email}
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="pp-field">
            <label className="pp-label" htmlFor="event-select">
              Wydarzenie *
            </label>
            <select
              id="event-select"
              className="pp-select"
              value={selectedEventId}
              onChange={e => {
                setSelectedEventId(e.target.value);
                setError(null);
                setFormData(prev => ({
                  ...prev,
                  invitationKind: 'individual',
                }));
              }}
              disabled={loading || loadingEvents || locked}
              required
            >
              <option value="" disabled>
                {loadingEvents
                  ? 'Ładowanie wydarzeń...'
                  : events.length === 0
                    ? 'Brak dostępnych wydarzeń'
                    : 'Wybierz wydarzenie'}
              </option>
              {events.map(event => (
                <option
                  key={event.id}
                  value={event.id}
                  disabled={availableSeats(event) === 0}
                >
                  {event.title} — {event.date.toLocaleDateString('pl-PL')}{' '}
                  {event.maxGuests > 0
                    ? ` · wolne: ${availableSeats(event)}`
                    : ''}
                </option>
              ))}
            </select>
          </div>

          {selected && (
            <div role="status" className="add-contact-event__group">
              {plan.needed} miejsc · dostępne:{' '}
              {Number.isFinite(plan.free) ? plan.free : 'bez limitu'}
              {plan.skipped > 0 && (
                <div>
                  Już na liście: {plan.skipped}. Te osoby zostaną pominięte.
                </div>
              )}
              {plan.problem && <div>{plan.problem}</div>}
            </div>
          )}
          {report && <p role="status">{report}</p>}
          {loading && (
            <progress
              value={progress}
              max={plan.guests.length}
              aria-label="Postęp dodawania"
            />
          )}
          <label className="add-contact-event__delivery">
            <input
              type="checkbox"
              checked={send}
              disabled={loading}
              onChange={e => setSend(e.target.checked)}
            />{' '}
            Wyślij e-mail z zaproszeniem po dodaniu do listy gości
          </label>
          {!remaining && (
            <fieldset className="pp-field">
              <legend className="pp-label">Typ zaproszenia</legend>
              <div className="add-contact-event__options">
                {INVITATION_OPTIONS.map(option => (
                  <label
                    key={option.value}
                    className={`add-contact-event__option ${
                      formData.invitationKind === option.value
                        ? 'add-contact-event__option--selected'
                        : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="invitationKind"
                      value={option.value}
                      checked={formData.invitationKind === option.value}
                      onChange={() =>
                        setFormData(prev => ({
                          ...prev,
                          invitationKind: option.value,
                        }))
                      }
                      disabled={
                        loading ||
                        locked ||
                        (option.value !== 'individual' &&
                          !!selected &&
                          plan.free < 2) ||
                        (option.value === 'individual_with_companion' &&
                          !selected?.allowPlusOne)
                      }
                    />
                    <span className="add-contact-event__option-text">
                      <span className="add-contact-event__option-label">
                        {option.label}
                      </span>
                      <span className="add-contact-event__option-hint">
                        {option.hint}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {formData.invitationKind !== 'individual' && (
            <div className="add-contact-event__plus-one">
              <span className="add-contact-event__field-label">
                {formData.invitationKind === 'couple'
                  ? 'Dane partnera / partnerki'
                  : 'Dane osoby towarzyszącej'}
              </span>
              <div className="add-contact-event__plus-one-grid">
                <div className="pp-field">
                  <label className="pp-label" htmlFor="plus-one-first">
                    Imię
                  </label>
                  <input
                    id="plus-one-first"
                    type="text"
                    className="pp-input"
                    value={formData.plusOneDetails.firstName}
                    onChange={e =>
                      setFormData(prev => ({
                        ...prev,
                        plusOneDetails: {
                          ...prev.plusOneDetails,
                          firstName: e.target.value,
                        },
                      }))
                    }
                    disabled={loading}
                  />
                </div>
                <div className="pp-field">
                  <label className="pp-label" htmlFor="plus-one-last">
                    Nazwisko
                  </label>
                  <input
                    id="plus-one-last"
                    type="text"
                    className="pp-input"
                    value={formData.plusOneDetails.lastName}
                    onChange={e =>
                      setFormData(prev => ({
                        ...prev,
                        plusOneDetails: {
                          ...prev.plusOneDetails,
                          lastName: e.target.value,
                        },
                      }))
                    }
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="pp-field">
                <label className="pp-label" htmlFor="plus-one-diet">
                  Ograniczenia dietetyczne
                </label>
                <input
                  id="plus-one-diet"
                  type="text"
                  className="pp-input"
                  value={formData.plusOneDetails.dietaryRestrictions}
                  onChange={e =>
                    setFormData(prev => ({
                      ...prev,
                      plusOneDetails: {
                        ...prev.plusOneDetails,
                        dietaryRestrictions: e.target.value,
                      },
                    }))
                  }
                  disabled={loading}
                />
              </div>
            </div>
          )}
          <div className="pp-field">
            <label className="pp-label" htmlFor="event-notes">
              Notatka do wydarzenia (opcjonalnie)
            </label>
            <textarea
              id="event-notes"
              className="pp-textarea"
              rows={2}
              value={formData.eventSpecificNotes}
              onChange={e =>
                setFormData(prev => ({
                  ...prev,
                  eventSpecificNotes: e.target.value,
                }))
              }
              disabled={loading}
              placeholder="Dodaj informację dla organizatora…"
            />
          </div>
        </div>
      </form>
    </Modal>
  );
};

export default AddContactToEvent;
