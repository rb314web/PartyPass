import { tr, trCount } from '../../../../i18n/tr';
import { getIntlLocale } from '../../../../utils/locale';
import { watchCompletion } from './watchCompletion';
import InvitationConflict from './InvitationConflict';
import { eventZone } from '../../../../utils/eventWallTime';
import { DelayedSkeleton } from '../../DashboardViewSkeleton/DashboardViewSkeleton';
import { useDateFormats } from '../../../../hooks/useAppearance';
import { invitationDiet } from '../../../../../functions/src/invitationDiet';
import React, { useState, useEffect, Suspense, lazy } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Calendar,
  MapPin,
  Search,
  AlignLeft,
  Send,
  Users,
  ArrowLeft,
  Edit,
  Copy,
  Trash2,
  CalendarX2,
  RotateCcw,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  Settings,
  Download,
  Plus,
  HelpCircle,
  ChevronDown,
  Loader2,
  QrCode, ScanLine
} from 'lucide-react';
import { format } from 'date-fns';
import type { FirebaseEvent } from '../../../../types/firebase';
import { EventService } from '../../../../services/firebase/eventService';
import { EventGuestService } from '../../../../services/firebase/eventGuestService';
import { Event, Contact, EventGuest, GuestStatus } from '../../../../types';
import {
  getPartyDisplayLabel,
  formatRsvpParticipants,
  formatMemberName,
  resolvePartyMembers,
  getInvitedSeatCount,
  getAttendingCountFromGuest,
  isMultiSeatInvitation,
  aggregateRsvpCountsFromGuests,
  getExpectedAttendanceFromGuests,
} from '../../../../utils/partyInvitationUtils';
import EventGuestPartyDisplay from './EventGuestPartyDisplay';
import GuestSendStatus from './GuestSendStatus';
import GuestInviteButton from './GuestInviteButton';
import { useRsvpDeadline } from '../../../../hooks/useRsvpDeadline';
import { useAuth } from '../../../../hooks/useAuth';
import type { DuplicateEventData } from '../DuplicateEventModal/DuplicateEventModal';
import LazyEventLocationMap from './EventLocationMap/LazyEventLocationMap';

import Toast, { ToastType } from '../../../common/Toast/Toast';
import Modal from '../../../common/Modal/Modal';
import EventStatsPanel from './EventStatsPanel';
import {
  getGuestStatusLabel,
  getGuestStatusIcon,
  getEventStatusLabel,
} from './eventStatusHelpers';
import './EventDetails.scss';
import { watchArrivals } from './arrivalService';
import EventArtwork from '../shared/EventArtwork';
import './Occasion.scss';

const DuplicateEventModal = lazy(
  () => import('../DuplicateEventModal/DuplicateEventModal')
);
const DeleteEventModal = lazy(
  () => import('../DeleteEventModal/DeleteEventModal')
);
const CancelEventModal = lazy(
  () => import('../CancelEventModal/CancelEventModal')
);
const DeleteGuestModal = lazy(() => import('./DeleteGuestModal'));
const RSVPLinkModal = lazy(() => import('./RSVPLinkModal'));
const GuestCheckIn = lazy(() => import('./GuestCheckIn'));
const InvitationManager = lazy(
  () => import('../InvitationManager/InvitationManager')
);
const AddContact = lazy(
  () => import('../../Contacts/AddContact/AddContact')
);
const AddContactsToEvent = lazy(
  () => import('../AddContactsToEvent/AddContactsToEvent')
);

const guestDiet = (guest: EventGuest) =>
  invitationDiet({
    ...guest,
    groupDietary: guest.dietaryRestrictions,
    rsvpDietaryRestrictions: guest.dietaryRestrictions,
  });
// Guests without a contact keep the organizer's note on the invitation itself.
const organizerNote = (guest: EventGuest & { contact: Contact }) =>
  guest.eventSpecificNotes || (guest.contactId ? '' : guest.contact.notes) || '';

const EventDetails: React.FC = () => {
  const { id } = useParams();
  const { user } = useAuth();
  return <EventDetailsView key={JSON.stringify([user?.id, id])} />;
};

const EventDetailsView: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const display = useDateFormats();
  const { user } = useAuth();  const [event, setEvent] = useState<Event | null>(null);
  const { closed: rsvpClosed } = useRsvpDeadline(event);
  const [entryOpen, setEntryOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [eventGuests, setEventGuests] = useState<Array<EventGuest & { contact: Contact }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [isChangingState, setIsChangingState] = useState(false);
  const [showGuestOptions, setShowGuestOptions] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [showDeleteEventModal, setShowDeleteEventModal] = useState(false);
  const [isDeletingEvent, setIsDeletingEvent] = useState(false);
  const [showInvitationManager, setShowInvitationManager] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isAddContactOpen, setIsAddContactOpen] = useState(false);
  const [isAddContactsOpen, setIsAddContactsOpen] = useState(false);
  const [showDeleteGuestModal, setShowDeleteGuestModal] = useState(false);
  const [guestToDelete, setGuestToDelete] = useState<(EventGuest & { contact: Contact }) | null>(null);
  const [isDeletingGuest, setIsDeletingGuest] = useState(false);
  const [showRSVPLinkModal, setShowRSVPLinkModal] = useState(false);
  const [selectedGuestForRSVP, setSelectedGuestForRSVP] = useState<(EventGuest & { contact: Contact }) | null>(null);
  const [statusDropdownOpen, setStatusDropdownOpen] = useState<EventGuest | null>(null);
  const [statusUpdatingGuestId, setStatusUpdatingGuestId] = useState<string | null>(null);
  const [phoneGuest, setPhoneGuest] = useState<EventGuest | null>(null);
  const [phoneError, setPhoneError] = useState('');
  const [editingInvitation, setEditingInvitation] = useState<EventGuest | null>(null);
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [editPlusOneType, setEditPlusOneType] = useState<'none' | 'spouse' | 'companion'>('none');
  const [editPlusOneDetails, setEditPlusOneDetails] = useState<{
    firstName?: string;
    lastName?: string;
    dietaryRestrictions?: string;
    dietaryConfirmed?: boolean;
  }>({});
  const [timeUntilEvent, setTimeUntilEvent] = useState<{
    days: number;
    hours: number;
    minutes: number;
    isPast: boolean;
  } | null>(null);
  const [toast, setToast] = useState<{ message: string; type: ToastType } | null>(null);

  const showToast = (message: string, type: ToastType = 'error') => {
    setToast({ message, type });
  };

  const guestStats = React.useMemo(
    () => aggregateRsvpCountsFromGuests(eventGuests),
    [eventGuests]
  );

  const expectedAttendance = React.useMemo(
    () => getExpectedAttendanceFromGuests(eventGuests),
    [eventGuests]
  );

  const syncEntryEvent = React.useCallback((data: FirebaseEvent | null) => {
    if (!id || !data || data.userId !== user?.id) {
      setEvent(null);
      setEventGuests([]);
      return;
    }
    setEvent(EventService.convertFirebaseEventToEvent(id, data));
  }, [id, user?.id]);

  const syncGuestsAndCounts = React.useCallback(
    async (eventData: Event) => {
      const guests = await EventGuestService.getEventGuests(eventData.id);
      const counts = aggregateRsvpCountsFromGuests(guests);
      setEventGuests(guests);
      setEvent({ ...eventData, ...counts });
    },
    []
  );

  useEffect(() => {
    if (!id || !user) return;

    const loadEvent = async () => {
      try {
        if (!user) {
          setEvent(null);
          setEventGuests([]);
          return;
        }
        
        const eventData = await EventService.getEventById(id, user.id);
        if (eventData) {
          await syncGuestsAndCounts(eventData);
        } else {
          setEvent(null);
          setEventGuests([]);
        }
        
        setLoading(false);
      } catch (error: any) {
        console.error('Błąd podczas ładowania wydarzenia:', error);
        setEvent(null);
        setEventGuests([]);
        setLoadFailed(true);
        setLoading(false);
      }
    };

    loadEvent();
  }, [id, user, syncGuestsAndCounts, attempt]);

  // Replies and changes from other tabs appear without a reload.
  const loadedId = loading ? undefined : event?.id;
  const deleting = React.useRef(false);
  useEffect(() => {
    if (!loadedId) return;
    return watchArrivals(
      loadedId,
      guests => {
        // Conflicts are resolved against the list the organizer is looking at.
        if (!guests.some(g => g.invitationConflict)) setEventGuests(guests);
      },
      () => {},
      data => {
        if (!deleting.current) syncEntryEvent(data);
      }
    );
  }, [loadedId, syncEntryEvent]);

  const location = useLocation();
  useEffect(() => {
    const action = location.state?.firstSteps;
    if (loading || !event || event.id !== id || !action) return;
    if (action === 'invite') setShowInvitationManager(true);
    if (action === 'guest') setIsAddContactOpen(true);
    if (action === 'contacts') setIsAddContactsOpen(true);
    navigate(location.pathname, { replace: true, state: null });
  }, [event, id, loading, location, navigate]);

  // Licznik czasu do wydarzenia
  useEffect(() => {
    if (!event) return;

    const eventDate =
      event.date instanceof Date ? event.date : new Date(event.date);
    
    const updateTimeUntil = () => {
      const now = new Date();
      const diff = eventDate.getTime() - now.getTime();
      const isPast = diff < 0;

      if (isPast) {
        setTimeUntilEvent({ days: 0, hours: 0, minutes: 0, isPast: true });
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

      setTimeUntilEvent({ days, hours, minutes, isPast: false });
    };

    updateTimeUntil();
    const interval = setInterval(updateTimeUntil, 60000); // Update every minute

    return () => clearInterval(interval);
  }, [event]);

  const activeId = event?.status === 'active' ? event.id : undefined;
  const eventTime = event?.date.getTime();
  const ownerId = user?.id;
  useEffect(() => {
    if (!activeId || !ownerId) return;
    return watchCompletion(activeId, ownerId, setEvent);
  }, [activeId, ownerId, eventTime]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (showGuestOptions && !(event.target as Element).closest('.event-details__section-header')) {
        setShowGuestOptions(false);
      }
      if (statusDropdownOpen && !(event.target as Element).closest('.event-details__guest-status-container')) {
        setStatusDropdownOpen(null);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showGuestOptions, statusDropdownOpen]);

  const handleBack = () => {
    navigate('/dashboard/events');
  };

  const handleEdit = () => {
    navigate(`/dashboard/events/edit/${id}`);
  };

  const handleDelete = () => {
    if (!event) return;
    setShowDeleteEventModal(true);
  };

  const handleConfirmDeleteEvent = async () => {
    if (!event) return;

    setIsDeletingEvent(true);
    deleting.current = true;
    try {
      await EventService.deleteEvent(event.id);
      navigate('/dashboard/events');
    } catch (error: unknown) {
      deleting.current = false;
      const message =
        error instanceof Error ? error.message : tr('Nieznany błąd');
      showToast(tr('Błąd podczas usuwania wydarzenia: {{message}}', { message }));
    } finally {
      setIsDeletingEvent(false);
    }
  };
  const changeState = async (status: 'active' | 'cancelled') => {
    if (!event || isChangingState) return;
    setIsChangingState(true);
    try {
      const updated = await EventService.updateEvent(event.id, { status }, event);
      setEvent(updated);
      showToast(
        status === 'cancelled'
          ? tr('Wydarzenie zostało odwołane.')
          : tr('Wydarzenie zostało przywrócone. Goście znów mogą odpowiadać.'),
        'success'
      );
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : tr('Nie udało się zmienić wydarzenia. Spróbuj ponownie.')
      );
    } finally {
      setShowCancelModal(false);
      setIsChangingState(false);
    }
  };

  const handleDuplicate = () => {
    if (!event) return;
    setShowDuplicateModal(true);
  };

  const handleDuplicateConfirm = async (duplicateData: DuplicateEventData) => {
    if (!event || !user) return;

    const result = await EventService.duplicateEvent(event.id, user.id, duplicateData);
    if (result.warning) {
      showToast(result.warning);
    } else {
      navigate('/dashboard/events');
    }
  };

  const handleAddGuests = () => {
    setShowGuestOptions(!showGuestOptions);
  };

  const handleAddNewGuest = () => {
    setIsAddContactOpen(true);
    setShowGuestOptions(false);
  };

  const handleAddContacts = () => {
    setIsAddContactsOpen(true);
    setShowGuestOptions(false);
  };

  const handleContactAdded = async (contact: Contact) => {
    // Po dodaniu kontaktu, automatycznie dodaj go do wydarzenia
    if (event && user) {
      try {
        await EventGuestService.addContactToEvent(event.id, contact.id, {
          contactId: contact.id,
          eventSpecificNotes: '',
          plusOneType: 'none'
        }, user?.id);
        // Przeładuj listę gości
        await handleGuestAdded();
      } catch (error) {
        console.error('Błąd podczas dodawania kontaktu do wydarzenia:', error);
        showToast(
          tr('Kontakt {{name}} zapisano, ale nie dodano go do wydarzenia. ', { name: `${contact.firstName} ${contact.lastName}` }) +
            (error instanceof Error ? error.message : tr('Spróbuj ponownie.'))
        );
      }
    }
  };

  const handleRemoveGuest = (guest: EventGuest & { contact: Contact }) => {
    setGuestToDelete(guest);
    setShowDeleteGuestModal(true);
  };

  const handleConfirmDeleteGuest = async () => {
    if (!event || !guestToDelete || guestToDelete.eventId !== event.id || isDeletingGuest) return;
    setIsDeletingGuest(true);
    try {
      await EventGuestService.removeGuestById(guestToDelete);
    } catch (error) {
      showToast(error instanceof Error ? error.message : tr('Nie udało się usunąć gościa.'));
    } finally {
      setShowDeleteGuestModal(false);
      setGuestToDelete(null);
      await handleGuestAdded();
      setIsDeletingGuest(false);
    }
  };

  const handleUpdateGuestStatus = async (newStatus: GuestStatus) => {
    const selection = statusDropdownOpen;
    if (!event || !selection || selection.eventId !== event.id || statusUpdatingGuestId) return;
    setStatusDropdownOpen(null);
    setStatusUpdatingGuestId(selection.id);
    try {
      await EventGuestService.updateGuestStatus(selection, newStatus);
    } catch (error) {
      showToast(error instanceof Error ? error.message : tr('Nie udało się zmienić statusu gościa.'));
    } finally {
      await handleGuestAdded();
      setStatusUpdatingGuestId(null);
    }
  };

  const handleShowRSVPLink = (eventGuest: EventGuest & { contact: Contact }) => {
    setSelectedGuestForRSVP(eventGuest);
    setShowRSVPLinkModal(true);
  };

  const handleEditPlusOne = (eventGuest: EventGuest & { contact: Contact }) => {
    const partner = eventGuest.partyMembers?.[1] ?? eventGuest.plusOneDetails;
    const couple = eventGuest.invitationKind === 'couple';
    const hasCompanion =
      partner ||
      eventGuest.invitedSeatCount === 2 ||
      eventGuest.invitationKind === 'individual_with_companion' ||
      eventGuest.plusOneType === 'withDetails' ||
      eventGuest.plusOneType === 'withoutDetails';
    setEditPlusOneType(couple ? 'spouse' : hasCompanion ? 'companion' : 'none');
    setEditPlusOneDetails(partner ? {
      firstName: partner.firstName || '',
      lastName: partner.lastName || '',
      dietaryRestrictions: partner.dietaryRestrictions || '',
    } : {});
    setEditingInvitation(eventGuest);
    setEditingGuestId(eventGuest.contact.id);
  };

  const handleSavePlusOne = async () => {
    if (!event || !editingGuestId || !editingInvitation) return;

    // Walidacja: dla opcji "Z mężem/żoną" imię i nazwisko są wymagane
    if (editPlusOneType === 'spouse') {
      if (!editPlusOneDetails.firstName?.trim() || !editPlusOneDetails.lastName?.trim()) {
        showToast(tr('Dla opcji "Z mężem/żoną" imię i nazwisko są wymagane'));
        return;
      }
    }

    try {
      setIsUpdating(true);
      // Mapuj typy: spouse i companion -> withDetails, none -> none
      const plusOneType = editPlusOneType === 'none' ? 'none' : 'withDetails';
      const plusOneDetails = (editPlusOneType === 'spouse' || editPlusOneType === 'companion') 
        ? editPlusOneDetails 
        : undefined;
      
      await EventGuestService.updateGuestPlusOne(
        event.id,
        editingGuestId,
        plusOneType,
        plusOneDetails,
        editPlusOneType === 'spouse' ? 'couple' : 'individual_with_companion',
        editingInvitation
      );
      
      // Przeładuj listę gości
      await handleGuestAdded();
      setEditingGuestId(null);
      setEditPlusOneType('none');
      setEditPlusOneDetails({});
    } catch (error) {
      if ((error as { code?: string }).code === 'functions/aborted') {
        setEditingGuestId(null);
        await handleGuestAdded();
      }
      console.error('Błąd podczas aktualizacji informacji o osobie towarzyszącej:', error);
      showToast(error instanceof Error ? error.message : tr('Wystąpił błąd podczas aktualizacji informacji'));
    } finally {
      setIsUpdating(false);
    }
  };

  const handleGuestAdded = async () => {
    if (id && user) {
      try {
        const eventData = await EventService.getEventById(id, user.id);
        if (eventData) {
          await syncGuestsAndCounts(eventData);
        }
      } catch (error) {
        console.error('Błąd podczas przeładowywania wydarzenia:', error);
      }
    }
  };

  const handleUpdateSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!event) return;
    
    setIsUpdating(true);
    try {
      const form = e.target as HTMLFormElement;
      const dresscode = form.dresscode.value.trim();
      const additionalInfo = form.additionalInfo.value.trim();

      const updateData = {
        dresscode,
        additionalInfo
      };

      const updatedEventData = await EventService.updateEvent(event.id, updateData, event);
      setEvent(updatedEventData);
      setShowSettingsModal(false);
    } catch (error: any) {
      showToast(tr('Wystąpił błąd podczas zapisywania ustawień: ') + error.message);
    } finally {
      setIsUpdating(false);
    }
  };

  const downloadGuestList = async () => {
    if (!event || eventGuests.length === 0) return;

    let rows;
    try {
      rows = await EventGuestService.getEventGuests(event.id);
    } catch {
      showToast(tr('Nie udało się pobrać aktualnej listy gości.'), 'error');
      return;
    }
    const counts = aggregateRsvpCountsFromGuests(rows);
    setEventGuests(rows);
    setEvent(current => current && { ...current, ...counts });
    if (!rows.length) {
      showToast(tr('Lista gości jest już pusta.'));
      return;
    }
    if (rows.some(g => g.invitationConflict)) {
      showToast(tr('Przed pobraniem listy sprawdź powtarzające się zaproszenia.'));
      return;
    }
    const field = (value: string | number) => {
      const text = String(value ?? '');
      const prefix = /^\s*[=+@-]/.test(text) ? "'" : '';
      return '"' + prefix + text.replace(/"/g, '""') + '"';
    };
    const csvData = [
      [tr('Imię'), tr('Nazwisko'), tr('Email'), tr('Telefon'), tr('Status RSVP'), tr('Data zaproszenia'),
        tr('Dieta'), tr('Wiadomość od gościa'), tr('Notatka organizatora'),
        tr('Liczba miejsc'), tr('Osoba towarzysząca'), tr('Liczba osób według RSVP'), tr('Uczestnicy według RSVP'), tr('Na miejscu')],
      ...rows.map(guest => [
        guest.contact.firstName, guest.contact.lastName, guest.contact.email, guest.contact.phone ?? '',
        getGuestStatusLabel(guest.status), guest.missingInvitationDate ? '' : format(guest.invitedAt, 'dd.MM.yyyy HH:mm'),
        guestDiet(guest), guest.rsvpNotes ?? '', organizerNote(guest),
        getInvitedSeatCount(guest),
        resolvePartyMembers(guest).slice(1).map(formatMemberName).join(', '),
        guest.status === 'pending' ? '' : guest.status === 'declined' ? 0 : getAttendingCountFromGuest(guest),
        formatRsvpParticipants(guest),
        guest.checkedInCount ?? 0,
      ]),
    ].map(row => row.map(field).join(';')).join('\r\n');
    const blob = new Blob(['\uFEFF', csvData], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = tr('goście_{{title}}_{{format}}.csv', { title: event.title, format: format(new Date(), 'dd-MM-yyyy') });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  if (loading) return <DelayedSkeleton variant="details" />;

  if (!event && loadFailed) {
    return (
      <div className="event-details">
        <div className="event-details__error">
          <AlertTriangle size={48} />
          <h2>{tr('Nie udało się wczytać wydarzenia')}</h2>
          <p>{tr('Sprawdź połączenie z internetem i spróbuj ponownie.')}</p>
          <button
            type="button"
            className="pp-btn pp-btn--primary"
            onClick={() => {
              setLoadFailed(false);
              setLoading(true);
              setAttempt(n => n + 1);
            }}
          >
            {tr('Spróbuj ponownie')}
          </button>
          <button type="button" onClick={handleBack} className="pp-btn pp-btn--outline">
            <ArrowLeft size={20} />
            {tr('Wróć do listy wydarzeń')}
          </button>
        </div>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="event-details">
        <div className="event-details__error">
          <AlertTriangle size={48} />
          <h2>{tr('Nie znaleziono wydarzenia')}</h2>
          <p>{tr('Wydarzenie o podanym ID nie istnieje lub nie masz do niego dostępu.')}</p>
          <button type="button" onClick={handleBack} className="pp-btn pp-btn--outline">
            <ArrowLeft size={20} />
            {tr('Wróć do listy wydarzeń')}
          </button>
        </div>
      </div>
    );
  }

  const term = query.trim().toLocaleLowerCase('pl');
  const conflicts = eventGuests.filter(g => g.invitationConflict);
  const invitationCount = eventGuests.length - conflicts.length + (conflicts[0]?.invitationConflict?.seats ?? 0);
  const visibleGuests = eventGuests.filter(guest => {
    if (guest.invitationConflict) return false;
    if (filter !== 'all' && (guest.status || 'pending') !== filter) return false;
    const { firstName, lastName, email, phone } = guest.contact;
    return !term || [firstName, lastName, email, phone, getPartyDisplayLabel(guest)]
      .join(' ').toLocaleLowerCase('pl').includes(term);
  });

  return (
    <div className="event-details occasion">
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      <div className="occasion-tools">
        <button type="button" onClick={handleBack}><ArrowLeft />{tr('Wydarzenia')}</button>
        <div>
          <button type="button" onClick={handleEdit}><Edit />{tr('Edytuj')}</button>
          <button type="button" onClick={handleDuplicate}><Copy />{tr('Duplikuj')}</button>
          {event.status === 'active' && (
            <button type="button" onClick={() => setShowCancelModal(true)}><CalendarX2 />{tr('Odwołaj')}</button>
          )}
          {event.status === 'cancelled' && event.date.getTime() > Date.now() && (
            <button type="button" disabled={isChangingState} onClick={() => void changeState('active')}><RotateCcw />{tr('Przywróć')}</button>
          )}
          <button type="button" onClick={handleDelete} aria-label={tr('Usuń wydarzenie')} title={tr('Usuń wydarzenie')}><Trash2 /></button>
        </div>
      </div>
      {event.status === 'cancelled' && (
        <p className="occasion-cancelled" role="status">
          <CalendarX2 size={18} />
          {tr('To wydarzenie jest odwołane. Goście widzą tę informację po otwarciu zaproszenia i nie mogą odpowiadać.')}
        </p>
      )}
      <header className="occasion-banner">
        <time className="occasion-date" dateTime={new Date(event.date).toISOString()} aria-hidden="true">
          <span>{event.date.toLocaleDateString(getIntlLocale(),{timeZone:eventZone(event.timeZone),month:'short'})}</span>
          <strong>{event.date.toLocaleDateString(getIntlLocale(),{timeZone:eventZone(event.timeZone),day:'2-digit'})}</strong>
          <span>{event.date.toLocaleDateString(getIntlLocale(),{timeZone:eventZone(event.timeZone),year:'numeric'})}</span>
        </time>
        <div className="occasion-heading">
          <div className="occasion-status">
            <span data-state={event.status}>{getEventStatusLabel(event.status)}</span>
            {timeUntilEvent && !timeUntilEvent.isPast && event.status === 'active' && (
              <span>{tr('Za {{days}} {{hours}} godz. {{minutes}} min', {
                days: timeUntilEvent.days > 0 && trCount(timeUntilEvent.days, ['{{count}} dzień', '{{count}} dni', '{{count}} dni']),
                hours: timeUntilEvent.hours,
                minutes: timeUntilEvent.minutes,
              }).replace(/ {2,}/, ' ')}</span>
            )}
          </div>
          <h1>{event.title}</h1>
          <div className="occasion-when">
            <span><Calendar />{display.date(event.date, eventZone(event.timeZone))}</span>
            <span><Clock />{display.time(event.date, eventZone(event.timeZone))} ({eventZone(event.timeZone)})</span>
            <span><MapPin />{event.location}</span>
          </div>
        </div>
        <button type="button" className="occasion-invite" disabled={event.status !== 'active'} onClick={() => setShowInvitationManager(true)}>
          <Send size={17} />{tr('Wyślij zaproszenia')}
        </button>
      </header>

      <div className="occasion-overview">
        <section className="occasion-panel occasion-info">
          <h2><AlignLeft size={18} />{tr('O wydarzeniu')}</h2>
          <EventArtwork event={event} className="occasion-cover" />
          <p>{event.description?.trim() || tr('Brak opisu wydarzenia.')}</p>
          <div className="occasion-deadline">
            <Clock size={18} />
            <div>{tr('Termin RSVP')}<strong>{event.rsvpDeadline
              ? [display.date(new Date(event.rsvpDeadline), eventZone(event.timeZone)), display.time(new Date(event.rsvpDeadline), eventZone(event.timeZone))].join(', ')
              : tr('Do dnia wydarzenia')}</strong></div>
          </div>
        </section>
        <section className="occasion-panel occasion-map">
          <h2><MapPin size={18} />{tr('Lokalizacja')}</h2>
          <LazyEventLocationMap location={event.location} />
        </section>

        <EventStatsPanel
          maxGuests={event.maxGuests}
          stats={guestStats}
          expectedAttendance={expectedAttendance}
          invitationCount={invitationCount}
          filter={filter}
          onFilter={next => {
            setFilter(next);
            setQuery('');
          }}
        />
      </div>
      <div className="occasion-workspace">
      <div className="event-details__guests">
        <div className="event-details__section-header">
          <h2><Users size={18} />{tr('Lista gości')} <small>{invitationCount}</small></h2>
          <div className="event-details__guest-actions">
            <button
              type="button"
              onClick={() => setEntryOpen(true)}
              disabled={!eventGuests.length || event.status === 'cancelled'}
              className="pp-btn pp-btn--outline"
            >
              <ScanLine size={18} /> {tr('Wejście i QR')}
            </button>
            <button type="button"
              onClick={downloadGuestList}
              disabled={eventGuests.length === 0}
              className="pp-btn pp-btn--outline"
            >
              <Download size={20} />
              {tr('Pobierz listę')}
            </button>
            <button type="button" onClick={handleAddGuests} disabled={event.status !== 'active'} className="pp-btn pp-btn--primary">
              <Plus size={20} />
              {tr('Dodaj gości')}
            </button>
            {showGuestOptions && (
              <div className="event-details__guest-dropdown">
                <button onClick={handleAddNewGuest} className="event-details__dropdown-item">
                  <Plus size={16} />
                  {tr('Dodaj nowy kontakt')}
                </button>
                <button onClick={handleAddContacts} className="event-details__dropdown-item">
                  <Users size={16} />
                  {tr('Dodaj z kontaktów')}
                </button>
              </div>
            )}
          </div>
        </div>

        {eventGuests.length > 0 ? (
          <div className="event-details__guests-list">
            {conflicts.length > 0 && (
              <InvitationConflict key={JSON.stringify(conflicts.map(g => [g.id,g.invitationConflict]))}
                guests={eventGuests} refresh={handleGuestAdded} onStale={showToast} />
            )}
            <div className="occasion-search">
              <label><Search size={17} /><input type="search" aria-label={tr('Szukaj gościa')}
                placeholder={tr('Szukaj gościa…')} value={query} onChange={e => setQuery(e.target.value)} /></label>
              <select aria-label={tr('Filtruj według statusu')} value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="all">{tr('Wszystkie statusy')}</option>
                <option value="accepted">{tr('Potwierdzeni')}</option>
                <option value="pending">{tr('Oczekujący')}</option>
                <option value="maybe">{tr('Niezdecydowani')}</option>
                <option value="declined">{tr('Odmówili')}</option>
              </select>
            </div>
            {!visibleGuests.length && <p role="status">{tr('Brak gości spełniających te kryteria.')}</p>}
            {visibleGuests.map((eventGuest) => {
              const isPartyGuest = isMultiSeatInvitation(eventGuest);
              const displayName =
                getPartyDisplayLabel(eventGuest) ||
                `${eventGuest.contact.firstName} ${eventGuest.contact.lastName}`.trim();

              return (
              <div
                key={`${eventGuest.id}-${eventGuest.contact.id}`}
                className="event-details__guest"
              >
                <div className="event-details__guest-info">
                  <span className="occasion-avatar" aria-hidden="true">
                    {displayName.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}
                  </span>
                  <div className="event-details__guest-name">
                    {displayName}
                  </div>
                  {isPartyGuest && (eventGuest.status || 'pending') !== 'pending' && (
                    <EventGuestPartyDisplay eventGuest={eventGuest} />
                  )}
                  {guestDiet(eventGuest) && (
                    <div className="event-details__guest-diet">
                      {tr('Dieta: {{guestDiet}}', { guestDiet: guestDiet(eventGuest) })}
                    </div>
                  )}
                  {eventGuest.rsvpNotes && (
                    <div className="event-details__guest-note">
                      {tr('Wiadomość od gościa: {{rsvpNotes}}', { rsvpNotes: eventGuest.rsvpNotes })}
                    </div>
                  )}
                  {organizerNote(eventGuest) && (
                    <div className="event-details__guest-note">
                      {tr('Twoja notatka: {{organizerNote}}', { organizerNote: organizerNote(eventGuest) })}
                    </div>
                  )}
                  {eventGuest.missingInvitationDate && <small role="status">{tr('Brak daty zaproszenia')}</small>}
                  {eventGuest.ambiguousCompanion && <small role="status">{tr('Możliwy dodatkowy wpis osoby towarzyszącej. Sprawdź listę.')}</small>}
                  <div className="event-details__guest-email">{eventGuest.contact.email}</div>
                  <GuestSendStatus
                    guest={eventGuest}
                    action={
                      event.status === 'active' &&
                      !rsvpClosed &&
                      !eventGuest.invitationConflict &&
                      eventGuest.contact.email?.trim() && (
                        <GuestInviteButton event={event} guest={eventGuest} onResult={showToast} />
                      )
                    }
                  />
                  {eventGuest.phoneConflict && !eventGuest.contactId && (
                    <button
                      type="button"
                      className="pp-btn pp-btn--outline"
                      onClick={() => { setPhoneError(''); setPhoneGuest(eventGuest); }}
                    >
                      {tr('Potwierdź telefon')}
                    </button>
                  )}
                </div>
                <div className="event-details__guest-actions">
                  <div className="event-details__guest-status-container">
                    <button 
                      onClick={() => {
                        if (statusUpdatingGuestId === eventGuest.id) return;
                        setStatusDropdownOpen(
                          statusDropdownOpen?.id === eventGuest.id ? null : eventGuest
                        );
                      }}
                      className={`event-details__guest-status-button${
                        statusUpdatingGuestId === eventGuest.id
                          ? ' event-details__guest-status-button--updating'
                          : ''
                      }`}
                      title={tr('Zmień status')}
                      data-status={eventGuest.status}
                      disabled={statusUpdatingGuestId === eventGuest.id}
                      aria-busy={statusUpdatingGuestId === eventGuest.id}
                    >
                      {statusUpdatingGuestId === eventGuest.id ? (
                        <Loader2
                          size={14}
                          className="event-details__guest-status-spinner"
                          aria-hidden
                        />
                      ) : (
                        getGuestStatusIcon(eventGuest.status as GuestStatus)
                      )}
                      <span className="event-details__guest-status-label">
                        {getGuestStatusLabel(eventGuest.status as GuestStatus)}
                      </span>
                      {statusUpdatingGuestId !== eventGuest.id && (
                        <ChevronDown size={14} aria-hidden />
                      )}
                    </button>
                    
                    {statusDropdownOpen?.id === eventGuest.id &&
                      statusUpdatingGuestId !== eventGuest.id && (
                      <div className="event-details__status-dropdown">
                        <button
                          disabled={eventGuest.status === 'pending'}
                          onClick={() => handleUpdateGuestStatus('pending')}
                          className={`event-details__status-dropdown-item ${eventGuest.status === 'pending' ? 'event-details__status-dropdown-item--active' : ''}`}
                          data-status="pending"
                        >
                          <Clock size={16} />
                          {tr('Oczekuje')}
                        </button>
                        <button
                          disabled={eventGuest.status === 'accepted'}
                          onClick={() => handleUpdateGuestStatus('accepted')}
                          className={`event-details__status-dropdown-item ${eventGuest.status === 'accepted' ? 'event-details__status-dropdown-item--active' : ''}`}
                          data-status="accepted"
                        >
                          <CheckCircle size={16} />
                          {tr('Potwierdził')}
                        </button>
                        <button
                          disabled={eventGuest.status === 'maybe'}
                          onClick={() => handleUpdateGuestStatus('maybe')}
                          className={`event-details__status-dropdown-item ${eventGuest.status === 'maybe' ? 'event-details__status-dropdown-item--active' : ''}`}
                          data-status="maybe"
                        >
                          <HelpCircle size={16} />
                          {tr('Może')}
                        </button>
                        <button
                          disabled={eventGuest.status === 'declined'}
                          onClick={() => handleUpdateGuestStatus('declined')}
                          className={`event-details__status-dropdown-item ${eventGuest.status === 'declined' ? 'event-details__status-dropdown-item--active' : ''}`}
                          data-status="declined"
                        >
                          <XCircle size={16} />
                          {tr('Odrzucił')}
                        </button>
                      </div>
                    )}
                  </div>
                  
                  {/* Przycisk linku RSVP i QR */}
                  <button 
                    onClick={() => handleShowRSVPLink(eventGuest)}
                    className="event-details__guest-rsvp"
                    title={tr('Generuj link RSVP i kod QR')}
                  >
                    <QrCode size={18} />
                  </button>
                  
                  <button
                    onClick={() => handleEditPlusOne(eventGuest)}
                    className="event-details__guest-edit"
                    title={tr('Edytuj informacje o osobie towarzyszącej')}
                  >
                    <Edit size={18} />
                  </button>
                  
                  <button 
                    onClick={() => handleRemoveGuest(eventGuest)}
                    className="event-details__guest-remove"
                    title={tr('Usuń gościa')}
                  >
                    <Trash2 size={20} />
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        ) : (
          <div className="event-details__no-guests">
            <Users size={48} />
            <h3>{tr('Brak gości')}</h3>
            <p>{tr('Dodaj pierwszych gości do swojego wydarzenia!')}</p>
          </div>
        )}
      </div>

      <div className="event-details__settings">
        <div className="event-details__section-header">
          <h2><Settings size={18} />{tr('Dodatkowe informacje')}</h2>
          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="pp-btn pp-btn--outline"
          >
            <Settings size={20} />
            {tr('Zmień ustawienia')}
          </button>
        </div>

        <div className="event-details__settings-grid">
          <div className="event-details__setting">
            <h4>{tr('Dress code')}</h4>
            <p>{event.dresscode || tr('Nie określono')}</p>
          </div>
          <div className="event-details__setting">
            <h4>{tr('Uwagi')}</h4>
            <p>{event.additionalInfo || tr('Brak dodatkowych informacji')}</p>
          </div>
        </div>

        {showSettingsModal && (
          <Modal
            open={showSettingsModal}
            onClose={() => setShowSettingsModal(false)}
            title={tr('Ustawienia wydarzenia')}
            size="md"
            closeDisabled={isUpdating}
            footer={
              <>
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="pp-btn pp-btn--outline"
                  disabled={isUpdating}
                >
                  {tr('Anuluj')}
                </button>
                <button
                  type="submit"
                  form="event-settings-form"
                  className="pp-btn pp-btn--primary"
                  disabled={isUpdating}
                >
                  {isUpdating ? tr('Zapisywanie...') : tr('Zapisz zmiany')}
                </button>
              </>
            }
          >
            <form
              id="event-settings-form"
              onSubmit={handleUpdateSettings}
              className="event-details__settings-form"
            >
              <div className="pp-field">
                <label className="pp-label" htmlFor="dresscode">
                  {tr('Dress code')}
                </label>
                <input
                  type="text"
                  id="dresscode"
                  name="dresscode"
                  className="pp-input"
                  defaultValue={event.dresscode || ''}
                  placeholder={tr('np. Strój elegancki')}
                />
              </div>

              <div className="pp-field">
                <label className="pp-label" htmlFor="additionalInfo">
                  {tr('Dodatkowe informacje')}
                </label>
                <textarea
                  id="additionalInfo"
                  name="additionalInfo"
                  className="pp-textarea"
                  defaultValue={event.additionalInfo || ''}
                  placeholder={tr('Dodatkowe informacje dla gości...')}
                  rows={4}
                />
              </div>
            </form>
          </Modal>
        )}
      </div>

      </div>
      {/* Modal duplikowania wydarzenia */}
      {event && showDuplicateModal && (
        <Suspense fallback={null}>
          <DuplicateEventModal
            isOpen={showDuplicateModal}
            onClose={() => setShowDuplicateModal(false)}
            event={event}
            onDuplicate={handleDuplicateConfirm}
          />
        </Suspense>
      )}

      {entryOpen && (
        <Suspense fallback={<p role="status">{tr('Ładowanie listy wejść…')}</p>}>
          <GuestCheckIn key={event.id} event={event} guests={eventGuests} onGuests={setEventGuests} onEvent={syncEntryEvent} onClose={() => setEntryOpen(false)} />
        </Suspense>
      )}
      {event && showInvitationManager && (
        <Suspense fallback={null}>
          <InvitationManager
            event={event}
            onClose={() => setShowInvitationManager(false)}
          />
        </Suspense>
      )}

      {isAddContactOpen && (
        <Suspense fallback={null}>
          <AddContact
            open={isAddContactOpen}
            onClose={() => setIsAddContactOpen(false)}
            onContactAdded={handleContactAdded}
          />
        </Suspense>
      )}

      {event && isAddContactsOpen && (
        <Suspense fallback={null}>
          <AddContactsToEvent
            open={isAddContactsOpen}
            onClose={() => setIsAddContactsOpen(false)}
            eventId={event.id}
            eventTitle={event.title}
            allowPlusOne={event.allowPlusOne === true}
            freeSeats={event.maxGuests > 0 ? Math.max(0, event.maxGuests - guestStats.guestCount) : Infinity}
            onContactsAdded={handleGuestAdded}
          />
        </Suspense>
      )}

      {phoneGuest && (
        <Modal open onClose={() => setPhoneGuest(null)} title={tr('Potwierdź telefon')} size="md" closeDisabled={isUpdating}>
          <form onSubmit={async e => {
            e.preventDefault();
            if (isUpdating) return;
            const phone = String(new FormData(e.currentTarget).get('phone') ?? '');
            setIsUpdating(true);
            try {
              await EventGuestService.confirmGuestPhone(event.id, phoneGuest.id, phone);
              setPhoneGuest(null);
              await handleGuestAdded();
            } catch (error) {
              setPhoneError(error instanceof Error ? error.message : tr('Nie udało się zapisać numeru.'));
            } finally {
              setIsUpdating(false);
            }
          }}>
            <p>{phoneGuest.firstName} {phoneGuest.lastName} · {phoneGuest.email}</p>
            <p>{tr('Zapisy telefonu różnią się. Wpisz sprawdzony numer lub pozostaw puste pole, aby usunąć oba zapisy.')}</p>
            <label className="pp-label" htmlFor="guest-confirm-phone">{tr('Numer telefonu')}</label>
            <input id="guest-confirm-phone" name="phone" className="pp-input" type="tel" autoComplete="off" disabled={isUpdating} />
            {phoneError && <p role="alert">{phoneError}</p>}
            <button type="submit" className="pp-btn pp-btn--primary" disabled={isUpdating}>{tr('Zapisz telefon')}</button>
          </form>
        </Modal>
      )}

      {/* Modal edycji osoby towarzyszącej */}
      <Modal
        open={!!editingGuestId}
        onClose={() => {
          setEditingGuestId(null);
          setEditPlusOneType('none');
          setEditPlusOneDetails({});
        }}
        title={tr('Edytuj informacje o osobie towarzyszącej')}
        size="md"
        closeDisabled={isUpdating}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setEditingGuestId(null);
                setEditPlusOneType('none');
                setEditPlusOneDetails({});
              }}
              className="pp-btn pp-btn--outline"
              disabled={isUpdating}
            >
              {tr('Anuluj')}
            </button>
            <button
              type="submit"
              form="plus-one-form"
              className="pp-btn pp-btn--primary"
              disabled={
                isUpdating ||
                (editPlusOneType === 'spouse' &&
                  (!editPlusOneDetails.firstName?.trim() ||
                    !editPlusOneDetails.lastName?.trim()))
              }
            >
              {isUpdating ? tr('Zapisywanie...') : tr('Zapisz zmiany')}
            </button>
          </>
        }
      >
        {(() => {
          const guest = eventGuests.find(
            g =>
              g.contactId === editingGuestId ||
              g.contact.id === editingGuestId
          );
          if (guest) {
            return (
              <p className="event-details__modal-guest-info">
                {guest.contact.firstName} {guest.contact.lastName}
              </p>
            );
          }
          return null;
        })()}

        <form
          id="plus-one-form"
          onSubmit={e => {
            e.preventDefault();
            handleSavePlusOne();
          }}
        >
          <div className="pp-field">
            <span className="pp-label">{tr('Opcje gościa')}</span>
            <div className="event-details__radio-group">
              <label className="event-details__radio-label">
                <input
                  type="radio"
                  name="plusOneType"
                  value="none"
                  checked={editPlusOneType === 'none'}
                  onChange={() => setEditPlusOneType('none')}
                  disabled={isUpdating}
                />
                <span>{tr('Jedno miejsce')}</span>
              </label>
              <label className="event-details__radio-label">
                <input
                  type="radio"
                  name="plusOneType"
                  value="spouse"
                  checked={editPlusOneType === 'spouse'}
                  onChange={() => setEditPlusOneType('spouse')}
                  disabled={isUpdating}
                />
                <span>{tr('Z mężem/żoną')}</span>
              </label>
              <label className="event-details__radio-label">
                <input
                  type="radio"
                  name="plusOneType"
                  value="companion"
                  checked={editPlusOneType === 'companion'}
                  onChange={() => setEditPlusOneType('companion')}
                  disabled={isUpdating}
                />
                <span>{tr('Z osobą towarzyszącą')}</span>
              </label>
            </div>
          </div>

          <p>
            {tr('Dodanie drugiej osoby lub zmiana jej imienia albo nazwiska przywraca status „Oczekuje”. Po zmianie danych wpisz dietę ponownie. Po jej usunięciu potwierdzenie pozostanie tylko wtedy, gdy obejmowało głównego gościa.')}
          </p>
          {(editPlusOneType === 'spouse' ||
            editPlusOneType === 'companion') && (
            <>
              <div className="pp-field">
                <label className="pp-label" htmlFor="edit-plusone-firstname">
                  {editPlusOneType === 'spouse'
                    ? tr('Imię męża/żony')
                    : tr('Imię osoby towarzyszącej (opcjonalnie)')}
                  {editPlusOneType === 'spouse' && (
                    <span className="event-details__required"> *</span>
                  )}
                </label>
                <input
                  type="text"
                  id="edit-plusone-firstname"
                  value={editPlusOneDetails.firstName || ''}
                  onChange={e =>
                    setEditPlusOneDetails(prev => ({
                      ...prev,
                      firstName: e.target.value,
                      dietaryRestrictions: prev.dietaryConfirmed ? prev.dietaryRestrictions : '',
                    }))
                  }
                  className="pp-input"
                  placeholder={tr('Imię')}
                  disabled={isUpdating}
                  required={editPlusOneType === 'spouse'}
                />
              </div>

              <div className="pp-field">
                <label className="pp-label" htmlFor="edit-plusone-lastname">
                  {editPlusOneType === 'spouse'
                    ? tr('Nazwisko męża/żony')
                    : tr('Nazwisko osoby towarzyszącej (opcjonalnie)')}
                  {editPlusOneType === 'spouse' && (
                    <span className="event-details__required"> *</span>
                  )}
                </label>
                <input
                  type="text"
                  id="edit-plusone-lastname"
                  value={editPlusOneDetails.lastName || ''}
                  onChange={e =>
                    setEditPlusOneDetails(prev => ({
                      ...prev,
                      lastName: e.target.value,
                      dietaryRestrictions: prev.dietaryConfirmed ? prev.dietaryRestrictions : '',
                    }))
                  }
                  className="pp-input"
                  placeholder={tr('Nazwisko')}
                  disabled={isUpdating}
                  required={editPlusOneType === 'spouse'}
                />
              </div>

              <div className="pp-field">
                <label className="pp-label" htmlFor="edit-plusone-dietary">
                  {tr('Ograniczenia dietetyczne (opcjonalnie)')}
                </label>
                <input
                  type="text"
                  id="edit-plusone-dietary"
                  value={editPlusOneDetails.dietaryRestrictions || ''}
                  onChange={e =>
                    setEditPlusOneDetails(prev => ({
                      ...prev,
                      dietaryRestrictions: e.target.value,
                      dietaryConfirmed: true,
                    }))
                  }
                  className="pp-input"
                  placeholder={tr('np. Wegetariańskie, bezglutenowe')}
                  disabled={isUpdating}
                />
              </div>
            </>
          )}
        </form>
      </Modal>

      {showCancelModal && (
        <Suspense fallback={null}>
          <CancelEventModal
            open
            event={event}
            onClose={() => setShowCancelModal(false)}
            onConfirm={() => void changeState('cancelled')}
            isSaving={isChangingState}
          />
        </Suspense>
      )}

      {showDeleteEventModal && (
        <Suspense fallback={null}>
          <DeleteEventModal
            open={showDeleteEventModal}
            event={event}
            onClose={() => {
              if (isDeletingEvent) return;
              setShowDeleteEventModal(false);
            }}
            onConfirm={handleConfirmDeleteEvent}
            isDeleting={isDeletingEvent}
          />
        </Suspense>
      )}

      {showDeleteGuestModal && (
        <Suspense fallback={null}>
          <DeleteGuestModal
            open={showDeleteGuestModal}
            guest={guestToDelete}
            onClose={() => {
              setShowDeleteGuestModal(false);
              setGuestToDelete(null);
            }}
            onConfirm={handleConfirmDeleteGuest}
            isDeleting={isDeletingGuest}
          />
        </Suspense>
      )}

      {event && showRSVPLinkModal && (
        <Suspense fallback={null}>
          <RSVPLinkModal
            open={showRSVPLinkModal}
            onClose={() => {
              setShowRSVPLinkModal(false);
              setSelectedGuestForRSVP(null);
            }}
            eventGuest={selectedGuestForRSVP}
            event={event}
          />
        </Suspense>
      )}
    </div>
  );
};

export default EventDetails;
