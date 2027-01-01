import { tr } from '../../../../i18n/tr';
import { eventZone, wallTime } from '../../../../utils/eventWallTime';
import { useEventDates } from '../shared/useEventDates';
import ReminderOptions from '../shared/ReminderOptions';
import { DelayedSkeleton } from '../../DashboardViewSkeleton/DashboardViewSkeleton';
// components/dashboard/Events/EditEvent/EditEvent.tsx
import React, { useState, useEffect, useLayoutEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Users,
  Clock,
  FileText,
  Save,
  X,
  Upload,
  Image as ImageIcon,
  AlertTriangle,
} from 'lucide-react';
import { format } from 'date-fns';
import { EventService } from '../../../../services/firebase/eventService';
import { Event } from '../../../../types';
import { useAuth } from '../../../../hooks/useAuth';
import LazyLocationPicker from '../shared/LazyLocationPicker';
import Toast, { ToastType } from '../../../common/Toast/Toast';
import Modal from '../../../common/Modal/Modal';
import PageHeader from '../../../common/PageHeader/PageHeader';
import CoverPicker from '../CreateEvent/CoverPicker';
import EventArtwork from '../shared/EventArtwork';
import {
  resolveEventCover,
  type EventCover,
} from '../../../../constants/eventCovers';
import './EditEvent.scss';

interface EventFormData {
  title: string;
  description: string;
  date: string;
  time: string;
  rsvpDeadlineDate: string;
  rsvpDeadlineTime: string;
  location: string;
  latitude?: number;
  longitude?: number;
  allowPlusOne: boolean;
  requireRSVP: boolean;
  reminderDays: number[];
  maxGuests: number;
  dresscode: string;
  additionalInfo: string;
  image?: File;
  coverPattern?: EventCover;
  coverSource?: Event['coverSource'];
}

const seatLimitMessage = (seats: number) =>
  tr('Miejsca zajęte przez zaproszenia: {{seats}}. Ustaw limit co najmniej {{seats}} albo najpierw usuń część gości.', { seats });

const EditEvent: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [event, setEvent] = useState<Event | null>(null);
  const zone = eventZone(event?.timeZone);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [reopen, setReopen] = useState(false);
  const [formData, setFormData] = useState<EventFormData>({
    title: '',
    description: '',
    date: '',
    time: '',
    rsvpDeadlineDate: '',
    rsvpDeadlineTime: '',
    location: '',
    allowPlusOne: false,
    requireRSVP: true,
    reminderDays: [],
    maxGuests: 50,
    dresscode: '',
    additionalInfo: '',
  });
  const [initialFormData, setInitialFormData] = useState<EventFormData | null>(
    null
  );
  const [imagePreview, setImagePreview] = useState<string>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: ToastType;
  } | null>(null);

  // Blokuj scrollowanie SYNCHRONICZNIE z renderowaniem modala
  useLayoutEffect(() => {
    if (!showCancelModal) return;

    // Wykonaj w następnej klatce aby uniknąć przeskakiwania
    const frameId = requestAnimationFrame(() => {
      // Oblicz szerokość scrollbara PRZED zmianami
      const scrollbarWidth =
        window.innerWidth - document.documentElement.clientWidth;

      // Zapisz bieżącą pozycję scroll
      const scrollY = window.scrollY || document.documentElement.scrollTop;
      const scrollX = window.scrollX || document.documentElement.scrollLeft;

      // Znajdź elementy
      const dashboardContent = document.querySelector(
        '.dashboard__content'
      ) as HTMLElement;
      const dashboardMain = document.querySelector(
        '.dashboard__main'
      ) as HTMLElement;
      const rootElement = document.getElementById('root') as HTMLElement;
      const htmlElement = document.documentElement;
      const bodyElement = document.body;

      // Zastosuj zmiany ATOMICZNIE - wszystko jednocześnie
      const styles = {
        html: htmlElement.style.cssText,
        body: bodyElement.style.cssText,
        root: rootElement ? rootElement.style.cssText : '',
        content: dashboardContent ? dashboardContent.style.cssText : '',
        main: dashboardMain ? dashboardMain.style.cssText : '',
      };

      // Zablokuj wszystko jednocześnie
      htmlElement.style.overflow = 'hidden';
      bodyElement.style.overflow = 'hidden';
      bodyElement.style.position = 'fixed';
      bodyElement.style.top = `-${scrollY}px`;
      bodyElement.style.left = `-${scrollX}px`;
      bodyElement.style.width = '100%';
      bodyElement.style.paddingRight = `${scrollbarWidth}px`;

      if (rootElement) {
        rootElement.style.overflow = 'hidden';
      }

      if (dashboardContent) {
        dashboardContent.style.overflow = 'hidden';
      }

      if (dashboardMain) {
        dashboardMain.style.overflow = 'hidden';
      }

      // Zapisz style w closure dla cleanup
      return () => {
        cancelAnimationFrame(frameId);

        // Przywróć scroll
        const scrollY = parseInt(bodyElement.style.top || '0') * -1;
        const scrollX = parseInt(bodyElement.style.left || '0') * -1;

        // Przywróć oryginalne style
        htmlElement.style.cssText = styles.html;
        bodyElement.style.cssText = styles.body;

        if (rootElement) {
          rootElement.style.cssText = styles.root;
        }

        if (dashboardContent) {
          dashboardContent.style.cssText = styles.content;
        }

        if (dashboardMain) {
          dashboardMain.style.cssText = styles.main;
        }

        // Przywróć pozycję scroll
        window.scrollTo(scrollX, scrollY);
      };
    });

    return () => {
      if (frameId) cancelAnimationFrame(frameId);

      // Bezpieczny cleanup
      const scrollY = parseInt(document.body.style.top || '0') * -1;
      const scrollX = parseInt(document.body.style.left || '0') * -1;

      const dashboardContent = document.querySelector(
        '.dashboard__content'
      ) as HTMLElement;
      const dashboardMain = document.querySelector(
        '.dashboard__main'
      ) as HTMLElement;
      const rootElement = document.getElementById('root') as HTMLElement;

      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.left = '';
      document.body.style.width = '';
      document.body.style.paddingRight = '';

      if (rootElement) {
        rootElement.style.overflow = '';
      }

      if (dashboardContent) {
        dashboardContent.style.overflow = '';
      }

      if (dashboardMain) {
        dashboardMain.style.overflow = '';
      }

      window.scrollTo(scrollX, scrollY);
    };
  }, [showCancelModal]);

  useEffect(() => {
    if (!id || !user?.id) return;

    const loadEvent = async () => {
      setLoadFailed(false);
      try {
        const eventData = await EventService.getEventById(id, user.id);
        if (eventData) {
          setEvent(eventData);
          setReopen(false);
          const zone = eventZone(eventData.timeZone);
          const start = wallTime(new Date(eventData.date), zone);
          const deadline = eventData.rsvpDeadline
            ? wallTime(new Date(eventData.rsvpDeadline), zone)
            : null;
          const initialData: EventFormData = {
            coverPattern: resolveEventCover(
              eventData.id,
              eventData.coverPattern
            ),
            coverSource:
              eventData.imageUrl && eventData.coverSource !== 'pattern'
                ? 'photo'
                : 'pattern',
            title: eventData.title,
            description: eventData.description,
            date: start.slice(0,10),
            time: start.slice(11),
            rsvpDeadlineDate: deadline ? deadline.slice(0,10) : '',
            rsvpDeadlineTime: deadline ? deadline.slice(11) : '',
            location: eventData.location,
            latitude: eventData.latitude, longitude: eventData.longitude,
            allowPlusOne: eventData.allowPlusOne ?? false, requireRSVP: eventData.requireRSVP ?? true,
            reminderDays: eventData.reminderDays ?? [],
            maxGuests: eventData.maxGuests,
            dresscode: eventData.dresscode || '',
            additionalInfo: eventData.additionalInfo || '',
          };
          setFormData(initialData);
          setInitialFormData(initialData);
        }
        setLoading(false);
      } catch (error: any) {
        console.error('Błąd podczas ładowania wydarzenia:', error);
        setLoadFailed(true);
        setLoading(false);
      }
    };

    loadEvent();
  }, [id, user?.id, loadAttempt]);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    if (name === 'date' || name === 'time') setReopen(false);
    setFormData(prev => ({
      ...prev,
      [name]: name === 'maxGuests' ? parseInt(value) || 0 : value,
    }));

    // Clear error for this field
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  useEffect(() => {
    if (!formData.image) {
      setImagePreview('');
      return;
    }
    const url = URL.createObjectURL(formData.image);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [formData.image]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    // Te same warunki co w storage.rules.
    if (!/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/.test(file.type)) {
      setToast({ message: tr('Wybierz plik graficzny.'), type: 'error' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setToast({ message: tr('Zdjęcie może mieć najwyżej 10 MB.'), type: 'error' });
      return;
    }
    setFormData(prev => ({ ...prev, image: file, coverSource: 'photo' }));
  };

  const { eventDate: eventDateTime, rsvpDeadline } = useEventDates(formData, zone, event);

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.title.trim()) {
      newErrors.title = tr('Tytuł wydarzenia jest wymagany');
    }

    if (!formData.description.trim()) {
      newErrors.description = tr('Opis wydarzenia jest wymagany');
    }

    if (!formData.date) {
      newErrors.date = tr('Data wydarzenia jest wymagana');
    }

    if (!formData.time) {
      newErrors.time = tr('Godzina wydarzenia jest wymagana');
    } else if (formData.date && Number.isNaN(eventDateTime.getTime())) {
      newErrors.time = tr('Ta godzina nie istnieje w strefie ') + zone;
    }

    if (!formData.location.trim()) {
      newErrors.location = tr('Lokalizacja wydarzenia jest wymagana');
    }

    if (formData.maxGuests < 1) {
      newErrors.maxGuests = tr('Maksymalna liczba gości musi być większa od 0');
    } else if (event && formData.maxGuests < event.guestCount) {
      newErrors.maxGuests = seatLimitMessage(event.guestCount);
    }

    if (formData.rsvpDeadlineDate || formData.rsvpDeadlineTime) {
      if (!formData.rsvpDeadlineDate) {
        newErrors.rsvpDeadlineDate = tr('Uzupełnij datę terminu RSVP');
      } else if (!formData.rsvpDeadlineTime) {
        newErrors.rsvpDeadlineTime = tr('Uzupełnij godzinę terminu RSVP');
      } else if (!rsvpDeadline || Number.isNaN(rsvpDeadline.getTime())) {
        newErrors.rsvpDeadlineTime = tr('Nieprawidłowy termin RSVP w strefie ') + zone;
      } else if (rsvpDeadline > eventDateTime) {
        newErrors.rsvpDeadlineDate = tr('Termin RSVP nie może być po dacie wydarzenia');
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm() || !event) return;

    setSaving(true);

    try {
      const reactivate = reopen && event.status === 'completed';
      if (reactivate && eventDateTime.getTime() <= Date.now()) {
        setErrors({ date: tr('Aby wznowić wydarzenie, wybierz przyszły termin.') });
        return;
      }
      const updateData = {
        ...(reactivate && { status: 'active' as const }),
        title: formData.title,
        description: formData.description,
        date: eventDateTime,
        rsvpDeadline,
        reminderDays: formData.reminderDays,
        location: formData.location,
        latitude: formData.latitude, longitude: formData.longitude,
        allowPlusOne: formData.allowPlusOne ?? false, requireRSVP: formData.requireRSVP ?? true,
        maxGuests: formData.maxGuests,
        dresscode: formData.dresscode,
        additionalInfo: formData.additionalInfo,
        ...(formData.coverPattern !== initialFormData?.coverPattern && {
          coverPattern: formData.coverPattern,
        }),
        ...(formData.coverSource !== initialFormData?.coverSource && {
          coverSource: formData.coverSource,
        }),
        image: formData.coverSource === 'photo' ? formData.image : undefined,
      };

      await EventService.updateEvent(event.id, updateData, event);
      navigate(`/dashboard/events/${event.id}`);
    } catch (error: any) {
      // Guests may have been added after this form was opened.
      const current = await EventService.getEventById(event.id, event.userId).catch(() => null);
      if (current && formData.maxGuests < current.guestCount) {
        setEvent(previous => previous && { ...previous, guestCount: current.guestCount });
        setErrors({ maxGuests: seatLimitMessage(current.guestCount) });
        return;
      }
      setToast({
        message: tr('Błąd podczas zapisywania wydarzenia: {{message}}', { message: error.message }),
        type: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    // Sprawdź czy są niezapisane zmiany
    const hasChanges =
      initialFormData &&
      (reopen || formData.title !== initialFormData.title ||
        formData.description !== initialFormData.description ||
        formData.date !== initialFormData.date ||
        formData.time !== initialFormData.time ||
        formData.rsvpDeadlineDate !== initialFormData.rsvpDeadlineDate ||
        formData.rsvpDeadlineTime !== initialFormData.rsvpDeadlineTime ||
        formData.location !== initialFormData.location ||
        formData.latitude !== initialFormData.latitude ||
        formData.longitude !== initialFormData.longitude ||
        formData.allowPlusOne !== initialFormData.allowPlusOne ||
        formData.reminderDays.join() !== initialFormData.reminderDays.join() ||
        formData.requireRSVP !== initialFormData.requireRSVP ||
        formData.maxGuests !== initialFormData.maxGuests ||
        formData.dresscode !== initialFormData.dresscode ||
        formData.additionalInfo !== initialFormData.additionalInfo ||
        formData.coverPattern !== initialFormData.coverPattern ||
        formData.coverSource !== initialFormData.coverSource ||
        (formData.coverSource === 'photo' && formData.image !== undefined));

    if (hasChanges) {
      setShowCancelModal(true);
    } else {
      navigate(`/dashboard/events/${id}`);
    }
  };

  const confirmCancel = () => {
    setShowCancelModal(false);
    navigate(`/dashboard/events/${id}`);
  };

  if (loading) return <DelayedSkeleton variant="form" />;

  if (!event) {
    return (
      <div className="pp-field-error edit-event__error">
        <AlertTriangle size={48} />
        <h2>
          {loadFailed
            ? tr('Nie udało się wczytać wydarzenia')
            : tr('Nie znaleziono wydarzenia')}
        </h2>
        {loadFailed ? (
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadAttempt(attempt => attempt + 1);
            }}
            className="pp-btn pp-btn--primary"
          >
            {tr('Spróbuj ponownie')}
          </button>
        ) : (
          <p>
            {tr('Wydarzenie o podanym ID nie istnieje lub nie masz do niego dostępu.')}
          </p>
        )}
        <button
          type="button"
          onClick={() => navigate('/dashboard/events')}
          className="pp-btn pp-btn--outline"
        >
          <ArrowLeft size={20} />
          {tr('Wróć do listy wydarzeń')}
        </button>
      </div>
    );
  }

  const canReopen = event.status === 'completed' && eventDateTime.getTime() > Date.now();

  return (
    <div className="edit-event">
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      <button
        type="button"
        onClick={handleCancel}
        className="pp-btn pp-btn--ghost pp-btn--sm edit-event__back"
      >
        <ArrowLeft size={18} />
        {tr('Wróć do wydarzenia')}
      </button>

      <PageHeader
        title={tr('Edytuj wydarzenie')}
        subtitle={event.title}
        icon={Calendar}
        className="edit-event__page-header"
      />

      <form
        id="edit-event-form"
        onSubmit={handleSubmit}
        className="edit-event__form"
      >
        <div className="edit-event__layout">
          <div className="edit-event__main">
            <div className="edit-event__section">
              <h2>
                <FileText />
                {tr('Podstawowe informacje')}
              </h2>

              <div className="pp-field edit-event__field">
                <label className="pp-label" htmlFor="title">
                  {tr('Tytuł wydarzenia *')}
                </label>
                <input
                  type="text"
                  id="title"
                  name="title"
                  value={formData.title}
                  onChange={handleInputChange}
                  placeholder={tr('Wprowadź tytuł wydarzenia')}
                  className={`pp-input${errors.title ? ' pp-input--error' : ''}`}
                />
                {errors.title && (
                  <span className="pp-field-error edit-event__error">
                    {errors.title}
                  </span>
                )}
              </div>

              <div className="pp-field edit-event__field">
                <label className="pp-label" htmlFor="description">
                  {tr('Opis wydarzenia *')}
                </label>
                <textarea
                  id="description"
                  name="description"
                  value={formData.description}
                  onChange={handleInputChange}
                  placeholder={tr('Opisz swoje wydarzenie...')}
                  rows={4}
                  className={`pp-textarea${errors.description ? ' pp-input--error' : ''}`}
                />
                {errors.description && (
                  <span className="pp-field-error edit-event__error">
                    {errors.description}
                  </span>
                )}
              </div>

              <div className="pp-field edit-event__field">
                <label className="pp-label" htmlFor="dresscode">
                  {tr('Dress code')}
                </label>
                <input
                  type="text"
                  className="pp-input"
                  id="dresscode"
                  name="dresscode"
                  value={formData.dresscode}
                  onChange={handleInputChange}
                  placeholder={tr('np. Strój elegancki, Casual')}
                />
              </div>

              <div className="pp-field edit-event__field">
                <label className="pp-label" htmlFor="additionalInfo">
                  {tr('Dodatkowe informacje')}
                </label>
                <textarea
                  className="pp-textarea"
                  id="additionalInfo"
                  name="additionalInfo"
                  value={formData.additionalInfo}
                  onChange={handleInputChange}
                  placeholder={tr('Dodatkowe informacje dla gości...')}
                  rows={3}
                />
              </div>
            </div>
            <div className="edit-event__section">
              <h2>
                <Users />
                {tr('Goście i RSVP')}
              </h2>
              <div className="pp-field edit-event__field">
                <label className="pp-label" htmlFor="maxGuests">
                  <Users size={20} />
                  {tr('Maksymalna liczba gości *')}
                </label>
                <input
                  type="number"
                  id="maxGuests"
                  name="maxGuests"
                  value={formData.maxGuests}
                  onChange={handleInputChange}
                  min="1"
                  className={`pp-input${errors.maxGuests ? ' pp-input--error' : ''}`}
                />
                {errors.maxGuests && (
                  <span className="pp-field-error edit-event__error">
                    {errors.maxGuests}
                  </span>
                )}
              </div>
              <div className="edit-event__row">
                <div className="pp-field edit-event__field">
                  <label className="pp-label" htmlFor="rsvpDeadlineDate">
                    <Clock size={20} />
                    {tr('Termin potwierdzeń (RSVP)')}
                  </label>
                  <input
                    type="date"
                    id="rsvpDeadlineDate"
                    name="rsvpDeadlineDate"
                    value={formData.rsvpDeadlineDate}
                    onChange={handleInputChange}
                    max={formData.date || undefined}
                    className={`pp-input${errors.rsvpDeadlineDate ? ' pp-input--error' : ''}`}
                  />
                  {errors.rsvpDeadlineDate && (
                    <span className="pp-field-error edit-event__error">
                      {errors.rsvpDeadlineDate}
                    </span>
                  )}
                </div>

                <div className="pp-field edit-event__field">
                  <label className="pp-label" htmlFor="rsvpDeadlineTime">
                    <Clock size={20} />
                    {tr('Godzina terminu')}
                  </label>
                  <input
                    type="time"
                    id="rsvpDeadlineTime"
                    name="rsvpDeadlineTime"
                    value={formData.rsvpDeadlineTime}
                    onChange={handleInputChange}
                    className={`pp-input${errors.rsvpDeadlineTime ? ' pp-input--error' : ''}`}
                  />
                  {errors.rsvpDeadlineTime && (
                    <span className="pp-field-error edit-event__error">
                      {errors.rsvpDeadlineTime}
                    </span>
                  )}
                </div>
              </div>
              <p className="edit-event__field-hint">
                {tr('Pozostaw puste, aby zezwolić na zmiany odpowiedzi do dnia wydarzenia.')}
              </p>
            </div>
          </div>
          <section className="edit-event__section edit-event__schedule">
            <h2>
              <Calendar />
              {tr('Termin i miejsce')}
            </h2>
            <div className="edit-event__row">
              <div className="pp-field edit-event__field">
                <label className="pp-label" htmlFor="date">
                  <Calendar size={20} />
                  {tr('Data wydarzenia * ({{zone}})', { zone })}
                </label>
                <input
                  type="date"
                  id="date"
                  name="date"
                  value={formData.date}
                  onChange={handleInputChange}
                  className={`pp-input${errors.date ? ' pp-input--error' : ''}`}
                />
                {errors.date && (
                  <span className="pp-field-error edit-event__error">
                    {errors.date}
                  </span>
                )}
              </div>

              <div className="pp-field edit-event__field">
                <label className="pp-label" htmlFor="time">
                  <Clock size={20} />
                  {tr('Godzina *')}
                </label>
                <input
                  type="time"
                  id="time"
                  name="time"
                  value={formData.time}
                  onChange={handleInputChange}
                  className={`pp-input${errors.time ? ' pp-input--error' : ''}`}
                />
                {errors.time && (
                  <span className="pp-field-error edit-event__error">
                    {errors.time}
                  </span>
                )}
              </div>
            </div>

            <div className="pp-field edit-event__field">
              <label className="pp-label" htmlFor="location">
                <MapPin size={20} />
                {tr('Lokalizacja *')}
              </label>
              <LazyLocationPicker
                value={formData.location}
                onChange={(location: string, latitude?: number, longitude?: number) =>
                  setFormData(prev => ({ ...prev, location, latitude, longitude }))
                }
                error={errors.location}
                placeholder={tr('Gdzie odbędzie się wydarzenie?')}
              />
            </div>
            <div className="pp-field edit-event__field">
              <label>
                <input type="checkbox" checked={formData.requireRSVP}
                  onChange={e => setFormData({ ...formData, requireRSVP: e.target.checked })} />
                {' '}{tr('Wymagaj potwierdzenia obecności')}
              </label>
              <label>
                <input type="checkbox" checked={formData.allowPlusOne}
                  onChange={e => setFormData({ ...formData, allowPlusOne: e.target.checked })} />
                {' '}{tr('Pozwól na osobę towarzyszącą (+1)')}
              </label>
            </div>
            {canReopen && (
              <div className="pp-field edit-event__field">
                <label>
                  <input type="checkbox" checked={reopen} onChange={e => setReopen(e.target.checked)} />
                  {' '}{tr('Wznów wydarzenie po zapisaniu zmian')}
                </label>
                <p>{tr('Bez zaznaczenia wydarzenie pozostanie zakończone. Wznowienie zachowa listę gości i odpowiedzi. Nadal ważne linki mogą znów przyjmować odpowiedzi.')}</p>
                {reopen && rsvpDeadline && rsvpDeadline.getTime() <= Date.now() && (
                    <p role="alert">{tr('Termin RSVP już minął. Aby przyjmować odpowiedzi, zmień lub usuń termin RSVP.')}</p>
                  )}
              </div>
            )}
            <ReminderOptions
              days={formData.reminderDays}
              onChange={reminderDays => setFormData(prev => ({ ...prev, reminderDays }))}
              start={eventDateTime}
              deadline={rsvpDeadline}
            />
          </section>

          <aside className="edit-event__section edit-event__art">
            <h2>
              <ImageIcon />
              {tr('Podgląd wydarzenia')}
            </h2>
            <div className="edit-event__preview">
              <EventArtwork
                className="edit-event__cover"
                event={{
                  id: event.id,
                  coverPattern: formData.coverPattern,
                  coverSource: formData.coverSource,
                  imageUrl: imagePreview || event.imageUrl,
                }}
              />
              <div className="edit-event__preview-text">
                <h3>{formData.title.trim() || tr('Tytuł wydarzenia')}</h3>
                <span>
                  <Calendar />
                  {formData.date
                    ? format(new Date(formData.date + 'T12:00'), 'dd.MM.yyyy')
                    : tr('Brak daty')}{' '}
                  · {formData.time || '–'}
                </span>
                <span>
                  <MapPin />
                  {formData.location.trim() || tr('Brak lokalizacji')}
                </span>
                <span>
                  <Users />
                  {tr('{{guestCount}} / {{maxGuests}} miejsc', { guestCount: event.guestCount, maxGuests: formData.maxGuests })}
                </span>
              </div>
            </div>

            <CoverPicker
              value={
                formData.coverSource === 'photo'
                  ? undefined
                  : formData.coverPattern
              }
              onChange={coverPattern =>
                setFormData(prev => ({
                  ...prev,
                  coverPattern,
                  coverSource: 'pattern',
                }))
              }
            />
            <div className="edit-event__photos">
              <label className="edit-event__upload">
                <Upload size={17} /> {tr('Wybierz zdjęcie')}
                <input
                  type="file"
                  name="image"
                  accept="image/*"
                  onChange={handleImageChange}
                />
              </label>
              {formData.image && (
                <button
                  type="button"
                  aria-pressed={formData.coverSource === 'photo'}
                  onClick={() =>
                    setFormData(prev => ({ ...prev, coverSource: 'photo' }))
                  }
                >
                  {formData.image.name}
                </button>
              )}
              {event.imageUrl && (
                <button
                  type="button"
                  aria-pressed={
                    !formData.image && formData.coverSource === 'photo'
                  }
                  onClick={() =>
                    setFormData(prev => ({
                      ...prev,
                      coverSource: 'photo',
                      image: undefined,
                    }))
                  }
                >
                  {tr('Zapisane zdjęcie')}
                </button>
              )}
            </div>
          </aside>
        </div>
        <div className="edit-event__actions">
          <button
            type="button"
            onClick={handleCancel}
            disabled={saving}
            className="pp-btn pp-btn--outline edit-event__cancel"
          >
            <X size={20} />
            {tr('Anuluj')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="pp-btn pp-btn--primary edit-event__save"
          >
            <Save size={20} />
            {saving ? tr('Zapisywanie...') : tr('Zapisz zmiany')}
          </button>
        </div>
      </form>

      <Modal
        open={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        title={tr('Anulować edycję?')}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setShowCancelModal(false)}
              className="pp-btn pp-btn--outline edit-event__modal-btn"
            >
              {tr('Kontynuuj edycję')}
            </button>
            <button
              type="button"
              onClick={confirmCancel}
              className="pp-btn pp-btn--danger edit-event__modal-btn"
            >
              {tr('Wróć do wydarzenia')}
            </button>
          </>
        }
      >
        <p className="edit-event__modal-text">
          {tr('Masz niezapisane zmiany. Czy na pewno chcesz anulować edycję?')}
        </p>
      </Modal>
    </div>
  );
};

export default EditEvent;
