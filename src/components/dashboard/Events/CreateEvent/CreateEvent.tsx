import { tr } from '../../../../i18n/tr';
import { getIntlLocale } from '../../../../utils/locale';
import ReminderOptions, { reminderLabel } from '../shared/ReminderOptions';
import { Feedback } from '../../../common/Toast/Toast';
// components/dashboard/Events/CreateEvent/CreateEvent.tsx
import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Crown,
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardCheck,
  Pencil,
  Save,
  Calendar,
  MapPin,
  Users,
  FileText,
  Clock,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import { EventService } from '../../../../services/firebase/eventService';
import { useEventDates } from '../shared/useEventDates';
import { coverPhotoError, revealPhoto } from '../shared/coverPhoto';
import {
  getPlanLimits,
  canCreateEvent,
  PlanType,
} from '../../../../services/firebase/planLimitsService';
import LazyLocationPicker from '../shared/LazyLocationPicker';
import Modal from '../../../common/Modal/Modal';
import PageHeader from '../../../common/PageHeader/PageHeader';
import {
  eventCovers,
  resolveEventCover,
  type EventCover,
} from '../../../../constants/eventCovers';
import CoverPicker from './CoverPicker';
import './CreateEvent.scss';

interface EventFormData {
  title: string;
  // Zmieniono typ maxGuests na number | string, aby obsłużyć komunikaty błędów
  description: string;
  date: string;
  time: string;
  rsvpDeadlineDate: string;
  rsvpDeadlineTime: string;
  location: string;
  latitude?: number;
  longitude?: number;
  maxGuests: number | string;
  tags: string[];
  isPrivate: boolean;
  requireRSVP: boolean;
  reminderDays: number[];
  allowPlusOne: boolean;
  dresscode: string;
  additionalInfo: string;
}

function localDay(value: Date) {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, '0'),
    String(value.getDate()).padStart(2, '0'),
  ].join('-');
}

interface CreateEventProps {
  eventCount: number | null;
  countFailed: boolean;
  retryCount: () => void;
}

const CreateEvent: React.FC<CreateEventProps> = ({
  eventCount,
  countFailed,
  retryCount,
}) => {
  const navigate = useNavigate();
  const fromGuide = useLocation().state?.firstSteps === true;
  const { id } = useParams();
  const { user } = useAuth();
  const isEditing = !!id;

  const [formData, setFormData] = useState<EventFormData>({
    title: '',
    description: '',
    date: '',
    time: '',
    rsvpDeadlineDate: '',
    rsvpDeadlineTime: '',
    location: '',
    latitude: undefined,
    longitude: undefined,
    // Propozycja mieści się w planie. Serwer i tak pilnuje limitu.
    maxGuests: Math.min(50, getPlanLimits(user?.planType ?? 'starter').guests),
    tags: [],
    isPrivate: true,
    requireRSVP: true,
    reminderDays: [],
    allowPlusOne: false,
    dresscode: '',
    additionalInfo: '',
  });

  const [coverPattern, setCoverPattern] = useState<EventCover>(
    eventCovers[0][0]
  );
  const [photo, setPhoto] = useState<File>();
  const [photoPreview, setPhotoPreview] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [currentStep, setCurrentStep] = useState(1);
  const [errors, setErrors] = useState<Partial<EventFormData>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [serverLimit, setServerLimit] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [editingSection, setEditingSection] = useState(false);
  const initial = useRef({ formData, coverPattern });

  const steps = [
    {
      id: 1,
      title: tr('Podstawowe informacje'),
      shortTitle: tr('Podstawy'),
      icon: FileText,
      description: tr('Nazwij wydarzenie i opowiedz, co planujesz.'),
    },
    {
      id: 2,
      title: tr('Data i miejsce'),
      shortTitle: tr('Termin'),
      icon: Calendar,
      description: tr('Ustal termin oraz lokalizację spotkania.'),
    },
    {
      id: 3,
      title: tr('Goście i ustawienia'),
      shortTitle: tr('Goście'),
      icon: Users,
      description: tr('Określ limit miejsc i dodatkowe preferencje.'),
    },
    {
      id: 4,
      title: tr('Sprawdź wydarzenie'),
      shortTitle: tr('Podsumowanie'),
      icon: ClipboardCheck,
      description: tr('Po zapisaniu możesz dodać gości i wysłać zaproszenia.'),
    },
  ];

  const planNames: Record<PlanType, string> = {
    starter: 'Starter',
    pro: 'Pro',
    enterprise: 'Enterprise',
  };
  const userPlan = user?.planType ?? 'starter';
  const maxAllowed = getPlanLimits(userPlan).guests;
  const limitLabel = Number.isFinite(maxAllowed)
    ? tr('limit {{maxAllowed}} gości łącznie', { maxAllowed })
    : tr('bez limitu gości');
  const planDisplayName = planNames[userPlan];
  const totalSteps = steps.length;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { eventDate, rsvpDeadline } = useEventDates(formData, zone);

  const renderSummaryValue = (
    value: string | null,
    placeholder: string
  ): React.ReactNode => {
    if (value && value.trim().length > 0) {
      return value;
    }

    return (
      <span className="create-event__summary-placeholder">{placeholder}</span>
    );
  };

  const renderSidebarContent = (): React.ReactNode => {
    const titleValue = formData.title.trim() || null;
    const dateValue = (() => {
      if (formData.date && formData.time) {
        if (!Number.isNaN(eventDate.getTime())) {
          return tr('{{date}} o {{time}}', {
            date: eventDate.toLocaleDateString(getIntlLocale(), {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            }),
            time: formData.time,
          });
        }
      }
      return null;
    })();

    const locationValue = formData.location.trim() || null;
    const guestsValue =
      Number(formData.maxGuests) > 0
        ? tr('Do {{value}} gości', { value: Number(formData.maxGuests) })
        : null;

    return (
      <>
        <div className="create-event__sidebar-card create-event__sidebar-card--summary">
          <div
            className="event-cover cover-summary"
            data-pattern={coverPattern}
            aria-hidden="true"
          >
            {photoPreview && <img key={photoPreview} src={photoPreview} alt="" onLoad={revealPhoto} />}
          </div>
          <div className="event-studio__eyebrow">{tr('Podgląd wydarzenia')}</div>
          <h3>{titleValue || tr('Twoje wydarzenie')}</h3>
          <div className="create-event__summary-list">
            <div className="create-event__summary-row">
              <Calendar size={16} />
              <div>
                {renderSummaryValue(dateValue, tr('Wybierz datę i godzinę'))}
              </div>
            </div>
            <div className="create-event__summary-row">
              <MapPin size={16} />
              <div>
                {renderSummaryValue(locationValue, tr('Dodaj lokalizację'))}
              </div>
            </div>
            <div className="create-event__summary-row">
              <Users size={16} />
              <div>{renderSummaryValue(guestsValue, tr('Ustal limit gości'))}</div>
            </div>
          </div>
          {formData.tags.length > 0 ? (
            <div className="create-event__summary-tags">
              {formData.tags.map(tag => (
                <span key={tag} className="create-event__summary-tag">
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
          <div className="create-event__summary-footnote">
            {tr('Plan {{planDisplayName}} • {{limitLabel}}', { planDisplayName, limitLabel })}
          </div>
        </div>
      </>
    );
  };

  const eventLimit = getPlanLimits(userPlan).events;
  const overGuestLimit = Number(formData.maxGuests) > maxAllowed;
  const checkQuota = !isEditing && Number.isFinite(eventLimit);
  const limitReached =
    checkQuota &&
    (serverLimit ||
      (eventCount !== null && !canCreateEvent(eventCount, userPlan)));

  useEffect(() => {
    if (eventCount !== null && canCreateEvent(eventCount, userPlan))
      setServerLimit(false);
  }, [eventCount, userPlan]);

  // Load event data if editing
  useEffect(() => {
    const loadEvent = async () => {
      if (isEditing && id && user?.id) {
        try {
          setIsLoading(true);
          const event = await EventService.getEventById(id, user.id);

          if (event) {
            setCoverPattern(resolveEventCover(event.id, event.coverPattern));
            // Convert event data to form format
            const eventDate = new Date(event.date);
            const dateStr = localDay(eventDate);
            const timeStr = eventDate.toTimeString().split(' ')[0].slice(0, 5);

            const deadline = event.rsvpDeadline
              ? new Date(event.rsvpDeadline)
              : null;
            const deadlineDateStr = deadline ? localDay(deadline) : '';
            const deadlineTimeStr = deadline
              ? deadline.toTimeString().split(' ')[0].slice(0, 5)
              : '';

            const loaded = {
              title: event.title,
              description: event.description,
              date: dateStr,
              time: timeStr,
              rsvpDeadlineDate: deadlineDateStr,
              rsvpDeadlineTime: deadlineTimeStr,
              location: event.location,
              latitude: event.latitude,
              longitude: event.longitude,
              maxGuests: event.maxGuests,
              tags: event.tags || [],
              isPrivate: event.isPrivate ?? true,
              requireRSVP: event.requireRSVP ?? true,
              reminderDays: event.reminderDays ?? [],
              allowPlusOne: event.allowPlusOne || false,
              dresscode: event.dresscode || '',
              additionalInfo: event.additionalInfo || '',
            };
            initial.current = {
              formData: loaded,
              coverPattern: resolveEventCover(event.id, event.coverPattern),
            };
            setFormData(loaded);
          }
        } catch (error) {
          console.error('Error loading event:', error);
          // TODO: Show error message and redirect to events list
        } finally {
          setIsLoading(false);
        }
      }
    };

    loadEvent();
  }, [isEditing, id, user?.id]);

  useEffect(() => {
    if (!photo) {
      setPhotoPreview('');
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const message = coverPhotoError(file);
    setPhotoError(message);
    if (!message) setPhoto(file);
  };

  const validateStep = (step: number): boolean => {
    const newErrors: Partial<EventFormData> = {};

    switch (step) {
      case 1:
        if (!formData.title.trim()) newErrors.title = tr('Tytuł jest wymagany');
        if (!formData.description.trim())
          newErrors.description = tr('Opis jest wymagany');
        break;
      case 2:
        if (!formData.date) newErrors.date = tr('Data jest wymagana');
        if (!formData.time) newErrors.time = tr('Godzina jest wymagana');
        if (!formData.location.trim())
          newErrors.location = tr('Lokalizacja jest wymagana');

        // Validate date format and value
        if (formData.date && formData.time) {
          try {
            // Check date format
            const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
            const timeRegex = /^\d{2}:\d{2}$/;

            if (!dateRegex.test(formData.date)) {
              newErrors.date = tr('Nieprawidłowy format daty');
            } else if (!timeRegex.test(formData.time)) {
              newErrors.time = tr('Nieprawidłowy format godziny');
            } else {
              // Check year is reasonable
              const year = parseInt(formData.date.split('-')[0]);
              const currentYear = new Date().getFullYear();

              if (year < currentYear || year > currentYear + 10) {
                newErrors.date = tr('Rok musi być między {{currentYear}} a {{value}}', { currentYear, value: currentYear + 10 });
              } else if (Number.isNaN(eventDate.getTime())) {
                newErrors.time = tr('Ta godzina nie istnieje w strefie ') + zone;
              } else if (eventDate.getTime() <= Date.now()) {
                newErrors.date = tr('Data nie może być w przeszłości');
              }
            }
          } catch {
            newErrors.date = tr('Nieprawidłowa data lub godzina');
          }
        }
        break;
      case 3:
        if (
          !Number.isInteger(Number(formData.maxGuests)) ||
          Number(formData.maxGuests) < 1
        ) {
          newErrors.maxGuests = tr('Podaj pełną liczbę miejsc, minimum 1');
        }

        if (Number(formData.maxGuests) > maxAllowed) {
          newErrors.maxGuests = tr('Twój plan pozwala na maksymalnie {{maxAllowed}} gości', { maxAllowed });
        }

        // Walidacja terminu RSVP (opcjonalny)
        if (formData.rsvpDeadlineDate || formData.rsvpDeadlineTime) {
          if (!formData.rsvpDeadlineDate) {
            newErrors.rsvpDeadlineDate = tr('Uzupełnij datę terminu RSVP');
          } else if (!formData.rsvpDeadlineTime) {
            newErrors.rsvpDeadlineTime = tr('Uzupełnij godzinę terminu RSVP');
          } else if (!rsvpDeadline || Number.isNaN(rsvpDeadline.getTime())) {
            newErrors.rsvpDeadlineTime = tr('Nieprawidłowy termin RSVP w strefie ') + zone;
          } else if (rsvpDeadline.getTime() <= Date.now()) {
            newErrors.rsvpDeadlineDate = tr('Termin RSVP nie może być w przeszłości');
          } else if (rsvpDeadline > eventDate) {
            newErrors.rsvpDeadlineDate = tr('Termin RSVP nie może być po dacie wydarzenia');
          }
        }
        break;
    }

    const first = Object.keys(newErrors)[0];
    if (!first) return true;
    setErrors(newErrors);
    setCurrentStep(step);
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLElement>(
        first === 'location'
          ? '.create-event .location-picker__search-field'
          : `.create-event [name="${first}"]`
      );
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'center' });
    });
    return false;
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;

    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));

    // Clear error when user starts typing
    if (errors[name as keyof EventFormData]) {
      setErrors(prev => ({
        ...prev,
        [name]: undefined,
      }));
    }
  };

  const handleAddTag = () => {
    if (newTag.trim() && !formData.tags.includes(newTag.trim())) {
      setFormData(prev => ({
        ...prev,
        tags: [...prev.tags, newTag.trim()],
      }));
      setNewTag('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setFormData(prev => ({
      ...prev,
      tags: prev.tags.filter(tag => tag !== tagToRemove),
    }));
  };

  const goTo = (step: number, edit = false) => {
    setEditingSection(edit);
    setErrors({});
    setSubmitError(null);
    setCurrentStep(step);
    requestAnimationFrame(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: 'start' });
    });
  };

  const handleNext = () => {
    if (isLoading) return;
    if (currentStep === totalSteps) {
      void handleSubmit();
      return;
    }
    if (!validateStep(currentStep)) return;
    if (
      editingSection &&
      !steps.slice(0, -1).every(step => validateStep(step.id))
    )
      return;
    goTo(editingSection ? totalSteps : currentStep + 1);
  };

  const requestDiscard = () => {
    if (
      newTag.trim() ||
      photo ||
      JSON.stringify(initial.current) !==
        JSON.stringify({ formData, coverPattern })
    ) {
      setShowDiscardModal(true);
    } else navigate('/dashboard/events');
  };

  const handleSubmit = async () => {
    if (!steps.slice(0, -1).every(step => validateStep(step.id))) return;
    setIsLoading(true);

    try {
      if (!user?.id) {
        throw new Error(tr('Użytkownik nie jest zalogowany'));
      }

      const eventData = {
        coverPattern,
        image: photo,
        title: formData.title,
        description: formData.description,
        date: eventDate,
        rsvpDeadline,
        reminderDays: formData.reminderDays,
        location: formData.location,
        latitude: formData.latitude,
        longitude: formData.longitude,
        maxGuests: Number(formData.maxGuests),
        tags: formData.tags,
        isPrivate: formData.isPrivate,
        requireRSVP: formData.requireRSVP,
        allowPlusOne: formData.allowPlusOne,
        dresscode: formData.dresscode || '',
        additionalInfo: formData.additionalInfo || '',
        guestCount: 0,
        acceptedCount: 0,
        declinedCount: 0,
        pendingCount: 0,
      };

      if (isEditing && id) {
        // Update existing event
        await EventService.updateEvent(id, eventData);
      } else {
        // Create new event
        await EventService.createEvent(user.id, eventData);
      }

      navigate(fromGuide ? '/dashboard' : '/dashboard/events', { replace: fromGuide });
    } catch (error) {
      console.error('Error saving event:', error);
      const errorMessage =
        error instanceof Error
          ? error.message
          : tr('Nie udało się zapisać wydarzenia');
      if (!isEditing && errorMessage.includes(tr('Osiągnięto limit wydarzeń w planie.'))) {
        setServerLimit(true);
        setSubmitError(null);
        return;
      }
      setSubmitError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 1:
        return (
          <div className="create-event__step-content">
            <div className="pp-field create-event__field">
              <label
                htmlFor="create-title"
                className="pp-label create-event__label"
              >
                {tr('Tytuł wydarzenia *')}
              </label>
              <input
                type="text"
                id="create-title"
                name="title"
                value={formData.title}
                onChange={handleInputChange}
                className={`pp-input ${errors.title ? 'pp-input--error' : ''}`}
                placeholder={tr('np. Urodziny Ani, Spotkanie zespołu...')}
                maxLength={100}
              />
              {errors.title && (
                <span className="pp-field-error create-event__error">
                  {errors.title}
                </span>
              )}
              <div className="create-event__char-count">
                {formData.title.length}/100
              </div>
            </div>

            <div className="pp-field create-event__field">
              <label
                htmlFor="create-description"
                className="pp-label create-event__label"
              >
                {tr('Opis wydarzenia *')}
              </label>
              <textarea
                id="create-description"
                name="description"
                value={formData.description}
                onChange={handleInputChange}
                className={`pp-textarea ${errors.description ? 'pp-input--error' : ''}`}
                placeholder={tr('Opisz swoje wydarzenie, podaj szczegóły, program, dress code...')}
                rows={4}
                maxLength={500}
              />
              {errors.description && (
                <span className="pp-field-error create-event__error">
                  {errors.description}
                </span>
              )}
              <div className="create-event__char-count">
                {formData.description.length}/500
              </div>
            </div>

            <div className="cover-photo">
              <label className="cover-photo__upload">
                <Upload size={17} aria-hidden="true" />
                <span>{photo ? photo.name : tr('Wybierz zdjęcie')}</span>
                <input
                  type="file"
                  name="image"
                  accept="image/*"
                  aria-label={tr('Wybierz zdjęcie')}
                  onChange={handlePhotoChange}
                />
              </label>
              {photo && (
                <button
                  type="button"
                  className="pp-btn pp-btn--outline"
                  onClick={() => setPhoto(undefined)}
                >
                  {tr('Usuń zdjęcie')}
                </button>
              )}
              <p className="create-event__field-help">
                {tr('Własne zdjęcie zastąpi motyw na okładce. Maksymalnie 10 MB.')}
              </p>
            </div>
            {photoError && <Feedback type="error">{photoError}</Feedback>}

            <CoverPicker
              value={photo ? undefined : coverPattern}
              onChange={pattern => {
                setCoverPattern(pattern);
                setPhoto(undefined);
                setPhotoError('');
              }}
            />

            <div className="pp-field create-event__field">
              <label className="pp-label create-event__label">
                {tr('Tagi (opcjonalne)')}
              </label>
              <div className="create-event__tags-input">
                <div className="create-event__tags">
                  {formData.tags.map((tag, index) => (
                    <span key={index} className="create-event__tag">
                      {tag}
                      <button
                        type="button"
                        aria-label={tr('Usuń tag {{tag}}', { tag })}
                        onClick={() => handleRemoveTag(tag)}
                        className="create-event__tag-remove"
                      >
                        <X size={14} />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="create-event__add-tag">
                  <input
                    type="text"
                    value={newTag}
                    onChange={e => setNewTag(e.target.value)}
                    onKeyDown={e =>
                      e.key === 'Enter' && (e.preventDefault(), handleAddTag())
                    }
                    className="create-event__tag-input"
                    placeholder={tr('Dodaj tag...')}
                    maxLength={20}
                  />
                  <button
                    type="button"
                    aria-label={tr('Dodaj tag')}
                    onClick={handleAddTag}
                    className="create-event__add-tag-btn"
                    disabled={
                      !newTag.trim() || formData.tags.includes(newTag.trim())
                    }
                  >
                    <Plus size={16} />
                  </button>
                </div>
              </div>
              <div className="create-event__field-help">
                {tr('Tagi pomogą w organizacji i wyszukiwaniu wydarzeń')}
              </div>
            </div>
          </div>
        );

      case 2:
        return (
          <div className="create-event__step-content">
            <div className="create-event__field-group">
              <div className="pp-field create-event__field">
                <label
                  htmlFor="create-date"
                  className="pp-label create-event__label"
                >
                  <Calendar size={16} />
                  {tr('Data wydarzenia *')}
                </label>
                <input
                  type="date"
                  id="create-date"
                  name="date"
                  value={formData.date}
                  onChange={handleInputChange}
                  className={`pp-input ${errors.date ? 'pp-input--error' : ''}`}
                  min={localDay(new Date())}
                  max={localDay(
                    new Date(new Date().getFullYear() + 10, 11, 31)
                  )}
                />
                {errors.date && (
                  <span className="pp-field-error create-event__error">
                    {errors.date}
                  </span>
                )}
              </div>

              <div className="pp-field create-event__field">
                <label
                  htmlFor="create-time"
                  className="pp-label create-event__label"
                >
                  <Clock size={16} />
                  {tr('Godzina *')}
                </label>
                <input
                  type="time"
                  id="create-time"
                  name="time"
                  value={formData.time}
                  onChange={handleInputChange}
                  className={`pp-input ${errors.time ? 'pp-input--error' : ''}`}
                />
                {errors.time && (
                  <span className="pp-field-error create-event__error">
                    {errors.time}
                  </span>
                )}
              </div>
            </div>

            <div className="pp-field create-event__field">
              <label className="pp-label create-event__label">
                <MapPin size={16} />
                {tr('Lokalizacja *')}
              </label>
              <LazyLocationPicker
                value={formData.location}
                onChange={(location: string, lat?: number, lng?: number) => {
                  if (location.trim())
                    setErrors(prev => ({ ...prev, location: undefined }));
                  setFormData(prev => ({
                    ...prev,
                    location,
                    latitude: lat,
                    longitude: lng,
                  }));
                }}
                error={errors.location}
                placeholder={tr('np. Sala konferencyjna, Restauracja Roma, ul. Kwiatowa 15...')}
              />
              <div className="create-event__field-help">
                {tr('Podaj dokładną lokalizację lub wybierz na mapie')}
              </div>
            </div>
          </div>
        );

      case 3:
        return (
          <div className="create-event__step-content">
            <div className="pp-field create-event__field">
              <label
                htmlFor="create-maxGuests"
                className="pp-label create-event__label"
              >
                <Users size={16} />
                {tr('Maksymalna liczba gości *')}
              </label>
              <input
                type="number"
                id="create-maxGuests"
                name="maxGuests"
                value={formData.maxGuests}
                onChange={handleInputChange}
                className={`pp-input ${errors.maxGuests ? 'pp-input--error' : ''}`}
                min="1"
                max={Number.isFinite(maxAllowed) ? maxAllowed : undefined}
              />
              {overGuestLimit && (
                <Feedback type="warning">
                  {tr('Plan {{planDisplayName}} obejmuje do {{maxAllowed}} gości łącznie. Zmniejsz liczbę miejsc lub', { planDisplayName, maxAllowed })}{' '}
                  <Link
                    to="/dashboard/plan"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {tr('sprawdź wyższe plany w nowej karcie')}
                  </Link>
                  .
                </Feedback>
              )}
              {!overGuestLimit && errors.maxGuests && (
                <span className="pp-field-error create-event__error">
                  {errors.maxGuests}
                </span>
              )}
              <div className="create-event__field-help">
                {tr('Plan {{planDisplayName}} • {{limitLabel}}', { planDisplayName, limitLabel })}
              </div>
            </div>

            <div className="pp-field create-event__field">
              <label className="pp-label create-event__label">
                <Clock size={16} />
                {tr('Termin potwierdzeń (RSVP)')}
              </label>
              <div className="create-event__field-group">
                <div className="pp-field create-event__field">
                  <input
                    type="date"
                    aria-label={tr('Data terminu RSVP')}
                    name="rsvpDeadlineDate"
                    value={formData.rsvpDeadlineDate}
                    onChange={handleInputChange}
                    className={`pp-input ${errors.rsvpDeadlineDate ? 'pp-input--error' : ''}`}
                    min={localDay(new Date())}
                    max={formData.date || undefined}
                  />
                  {errors.rsvpDeadlineDate && (
                    <span className="pp-field-error create-event__error">
                      {errors.rsvpDeadlineDate}
                    </span>
                  )}
                </div>
                <div className="pp-field create-event__field">
                  <input
                    type="time"
                    aria-label={tr('Godzina terminu RSVP')}
                    name="rsvpDeadlineTime"
                    value={formData.rsvpDeadlineTime}
                    onChange={handleInputChange}
                    className={`pp-input ${errors.rsvpDeadlineTime ? 'pp-input--error' : ''}`}
                  />
                  {errors.rsvpDeadlineTime && (
                    <span className="pp-field-error create-event__error">
                      {errors.rsvpDeadlineTime}
                    </span>
                  )}
                </div>
              </div>
              <div className="create-event__field-help">
                {tr('Do kiedy goście mogą potwierdzać i zmieniać odpowiedź. Pozostaw puste, aby zezwolić na zmiany do dnia wydarzenia.')}
              </div>
            </div>

            <div className="pp-field create-event__field">
              <label className="pp-label create-event__label">
                {tr('Ustawienia wydarzenia')}
              </label>
              <div className="create-event__options">
                <label className="create-event__option">
                  <input
                    type="checkbox"
                    name="requireRSVP"
                    checked={formData.requireRSVP}
                    onChange={handleInputChange}
                  />
                  <span className="create-event__option-custom"></span>
                  <div className="create-event__option-content">
                    <span className="create-event__option-title">
                      {tr('Wymagaj potwierdzenia obecności')}
                    </span>
                    <span className="create-event__option-description">
                      {tr('Na zaproszeniu pojawi się prośba o obowiązkową odpowiedź')}
                    </span>
                  </div>
                </label>

                <label className="create-event__option">
                  <input
                    type="checkbox"
                    name="allowPlusOne"
                    checked={formData.allowPlusOne}
                    onChange={handleInputChange}
                  />
                  <span className="create-event__option-custom"></span>
                  <div className="create-event__option-content">
                    <span className="create-event__option-title">
                      {tr('Pozwól na towarzysza (+1)')}
                    </span>
                    <span className="create-event__option-description">
                      {tr('Goście będą mogli przyprowadzić jedną dodatkową osobę')}
                    </span>
                  </div>
                </label>

                <p className="create-event__field-help">
                  {tr('Wydarzenie prywatne. Szczegóły widzą goście z aktywnym linkiem zaproszenia.')}
                </p>
              </div>
              <ReminderOptions
                days={formData.reminderDays}
                onChange={reminderDays => setFormData(prev => ({ ...prev, reminderDays }))}
                start={eventDate}
                deadline={rsvpDeadline}
              />
            </div>

            <div className="pp-field create-event__field">
              <label
                htmlFor="create-dresscode"
                className="pp-label create-event__label"
              >
                {tr('Dress code')}
              </label>
              <input
                type="text"
                id="create-dresscode"
                name="dresscode"
                value={formData.dresscode}
                onChange={handleInputChange}
                className="pp-input"
                placeholder={tr('np. Elegancki, Casual, Kostiumy...')}
              />
              <div className="create-event__field-help">
                {tr('Opcjonalne informacje o wymaganym ubiorze')}
              </div>
            </div>

            <div className="pp-field create-event__field">
              <label
                htmlFor="create-additionalInfo"
                className="pp-label create-event__label"
              >
                {tr('Dodatkowe informacje')}
              </label>
              <textarea
                id="create-additionalInfo"
                name="additionalInfo"
                value={formData.additionalInfo}
                onChange={handleInputChange}
                className="pp-textarea"
                placeholder={tr('Dodatkowe szczegóły, instrukcje, uwagi...')}
                rows={4}
              />
              <div className="create-event__field-help">
                {tr('Wszelkie dodatkowe informacje dla gości')}
              </div>
            </div>
          </div>
        );

      case 4: {
        const d = formData;
        const sections = [
          [
            d.title,
            d.description,
            d.tags.length ? tr('Tagi · ') + d.tags.join(', ') : '',
            photo ? tr('Zdjęcie · ') + photo.name : '',
          ],
          [
            eventDate.toLocaleString(getIntlLocale(), {
              dateStyle: 'long',
              timeStyle: 'short',
            }),
            d.location,
          ],
          [
            tr('Liczba miejsc · ') + d.maxGuests,
            d.reminderDays.length ? tr('Przypomnienia e-mail · ') + d.reminderDays.map(reminderLabel).join(tr(' i ')) + tr(' przed wydarzeniem') : tr('Przypomnienia automatyczne wyłączone'),
            d.requireRSVP
              ? tr('Potwierdzenie obecności wymagane')
              : tr('Potwierdzenie obecności opcjonalne'),
            rsvpDeadline
              ? tr('Termin RSVP · ') +
                rsvpDeadline.toLocaleString(getIntlLocale(), {
                  dateStyle: 'long',
                  timeStyle: 'short',
                })
              : tr('Odpowiedzi do rozpoczęcia wydarzenia'),
            d.allowPlusOne
              ? tr('Osoby towarzyszące dozwolone')
              : tr('Bez osób towarzyszących'),
            d.dresscode && tr('Strój · ') + d.dresscode,
            d.additionalInfo,
          ],
        ];
        return sections.map((lines, i) => (
          <section className="event-studio__review" key={steps[i].id}>
            <header>
              <h3>{steps[i].title}</h3>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => goTo(i + 1, true)}
                aria-label={tr('Edytuj · ') + steps[i].title}
              >
                <Pencil size={14} /> {tr('Edytuj')}
              </button>
            </header>
            {lines.map((line, j) => line && <p key={j}>{line}</p>)}
          </section>
        ));
      }
      default:
        return null;
    }
  };

  if (
    !isLoading &&
    checkQuota &&
    (countFailed || eventCount === null || limitReached)
  ) {
    const dirty = Boolean(
      formData.title ||
        formData.description ||
        newTag ||
        photo ||
        coverPattern !== initial.current.coverPattern
    );
    return (
      <div className="create-event">
        <section className="event-quota" aria-live="polite">
          {countFailed ? (
            <>
              <h1>{tr('Nie udało się sprawdzić limitu wydarzeń')}</h1>
              <button
                type="button"
                className="pp-btn pp-btn--primary"
                onClick={retryCount}
              >
                {tr('Spróbuj ponownie')}
              </button>
            </>
          ) : eventCount === null ? (
            <p role="status">{tr('Sprawdzam limit wydarzeń…')}</p>
          ) : (
            <>
              <span className="event-quota__icon">
                <Crown size={28} aria-hidden="true" />
              </span>
              <h1>{tr('Osiągnięto limit wydarzeń')}</h1>
              <p>
                {tr('Plan')} <strong>{planDisplayName}</strong> {tr('· wykorzystano')}{' '}
                <strong>
                  {tr('{{part}} z {{total}}', { part: Math.max(eventCount, eventLimit), total: eventLimit })}
                </strong>{' '}
                {tr('wydarzeń.')}
              </p>
              <p>
                {tr('Wybierz wyższy plan lub usuń niepotrzebne wydarzenie, aby utworzyć kolejne.')}
              </p>
              <Link
                className="pp-btn pp-btn--primary"
                to="/dashboard/plan"
                target={dirty ? '_blank' : undefined}
                rel="noopener noreferrer"
              >
                {userPlan === 'starter' ? tr('Ulepsz plan') : tr('Porównaj plany')}
                {dirty ? tr(' w nowej karcie') : ''} <ArrowRight size={17} />
              </Link>
            </>
          )}
          {dirty ? (
            <p>
              {tr('Twoje dane pozostaną w kreatorze, dopóki ta karta jest otwarta.')}
            </p>
          ) : (
            <Link to="/dashboard/events">{tr('Wróć do wydarzeń')}</Link>
          )}
          {dirty && (
            <Link
              to="/dashboard/events"
              target="_blank"
              rel="noopener noreferrer"
            >
              {tr('Otwórz wydarzenia w nowej karcie')}
            </Link>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="create-event">
      <div className="create-event__container">
        <button
          type="button"
          className="pp-btn pp-btn--ghost pp-btn--sm create-event__back"
          onClick={requestDiscard}
          disabled={isLoading}
        >
          <ArrowLeft size={18} />
          {tr('Wróć do wydarzeń')}
        </button>

        <PageHeader
          title={isEditing ? tr('Edytuj wydarzenie') : tr('Nowe wydarzenie')}
          subtitle={tr('Krok {{currentStep}} z {{totalSteps}}', { currentStep, totalSteps })}
          icon={Calendar}
          className="create-event__page-header"
        />

        <nav
          className="event-studio__rail"
          aria-label={tr('Kroki tworzenia wydarzenia')}
        >
          {steps.map(step => (
            <button
              type="button"
              key={step.id}
              disabled={isLoading || step.id >= currentStep}
              aria-current={step.id === currentStep ? 'step' : undefined}
              onClick={() =>
                goTo(step.id, currentStep === totalSteps || editingSection)
              }
            >
              <span>
                {step.id < currentStep ? (
                  <Check size={17} />
                ) : (
                  <step.icon size={17} />
                )}
              </span>
              {step.shortTitle}
            </button>
          ))}
        </nav>
        <div className="create-event__layout">
          <div className="create-event__main">
            <header className="event-studio__head">
              <h2 tabIndex={-1} ref={heading}>
                {steps[currentStep - 1].title}
              </h2>
              <p>{steps[currentStep - 1].description}</p>
            </header>
            {renderStepContent()}
            {/* Navigation */}
            <div className="create-event__navigation">
              {submitError && (
                <Feedback type="error">{submitError}</Feedback>
              )}
              <div className="create-event__navigation-row">
                <div>
                  {currentStep > 1 && (
                    <button
                      className="pp-btn pp-btn--outline create-event__nav-btn"
                      onClick={() => goTo(currentStep - 1, editingSection)}
                      disabled={isLoading}
                    >
                      {tr('Wstecz')}
                    </button>
                  )}
                </div>

                <button
                  className="pp-btn pp-btn--primary create-event__nav-btn"
                  onClick={handleNext}
                  disabled={isLoading || (currentStep === 3 && overGuestLimit)}
                >
                  {isLoading ? (
                    <div className="create-event__spinner"></div>
                  ) : (
                    <>
                      {currentStep === totalSteps ? (
                        <>
                          <Save size={20} />
                          {isEditing ? tr('Zapisz zmiany') : tr('Stwórz wydarzenie')}
                        </>
                      ) : (
                        <>
                          {editingSection
                            ? tr('Do podsumowania')
                            : currentStep === 3
                              ? tr('Podsumowanie')
                              : tr('Dalej')}
                          <ArrowRight size={17} />
                        </>
                      )}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
          <aside
            className="create-event__sidebar"
            data-review={currentStep === totalSteps}
          >
            {renderSidebarContent()}
          </aside>
        </div>
      </div>

      <Modal
        open={showDiscardModal}
        onClose={() => {
          setShowDiscardModal(false);
        }}
        title={tr('Porzucić zmiany?')}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="pp-btn pp-btn--outline"
              onClick={() => {
                setShowDiscardModal(false);
              }}
            >
              {tr('Kontynuuj edycję')}
            </button>
            <button
              type="button"
              className="pp-btn pp-btn--danger"
              onClick={() => navigate('/dashboard/events')}
            >
              {tr('Porzuć zmiany')}
            </button>
          </>
        }
      >
        <p className="create-event__discard-message">
          {tr('Masz niezapisane zmiany. Czy na pewno chcesz je porzucić?')}
        </p>
      </Modal>
    </div>
  );
};

export default CreateEvent;
