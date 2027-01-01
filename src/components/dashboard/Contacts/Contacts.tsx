import { tr, trCount } from '../../../i18n/tr';
import { prefersReducedMotion } from '../../../constants/languageMotion';
import { Feedback } from '../../common/Toast/Toast';
import React, {
  useState,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useEffect,
  useCallback,
  useRef,
  Suspense,
  lazy,
} from 'react';
import { createPortal } from 'react-dom';
import { Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Users,
  Search,
  X,
  ArrowUpDown,
  Plus,
  Upload,
  AlertCircle,
  Edit3,
  Trash2,
  Crown,
  CalendarPlus,
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { Contact } from '../../../types';
import { ContactService } from '../../../services/firebase/contactService';
import { queryKeys } from '../../../config/queryClient';
import { ContactMatch } from './ContactMatch';
import ContactDetails from './ContactDetails';
import { loadDirectory } from './directory';
import { safeStorage } from '../../../utils/safeStorage';
import {
  getPlanLimits,
  getContactLimitErrorMessage,
  PlanType,
} from '../../../services/firebase/planLimitsService';
import { useDashboardViewMotion } from '../../../hooks/useDashboardViewMotion';
import DashboardViewSkeleton, { DelayedSkeleton } from '../DashboardViewSkeleton/DashboardViewSkeleton';
import DashboardViewBody from '../DashboardViewBody/DashboardViewBody';
import PlanLimitPopover from '../../common/PlanLimitPopover/PlanLimitPopover';
import PageHeader from '../../common/PageHeader/PageHeader';
import { createContactMatcher, matchFields } from './contactSearch';
import {
  extraSorts,
  contactSortOptions,
  createContactComparator,
} from './contactSort';
import './Contacts.scss';

const ImportContacts = lazy(() => import('./ImportContacts/ImportContacts'));
const AddContact = lazy(() => import('./AddContact/AddContact'));
const AddContactToEvent = lazy(
  () => import('./AddContactToEvent/AddContactToEvent')
);
const EditContactModal = lazy(() => import('./EditContactModal'));
const DeleteContactModal = lazy(() => import('./DeleteContactModal'));

const ContactsRouteFallback = () => <DelayedSkeleton variant="list" />;

const EMPTY_CONTACTS: Contact[] = [];

const Contacts: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Stable refs for search
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Core state
  const queryClient = useQueryClient();
  const {
    showLoader,
    showContent,
    className: viewClassName,
    startLoading,
    finishLoading,
  } = useDashboardViewMotion({
    variant: 'async',
    pageClass: 'contacts',
  });
  const [actionError, setActionError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const activeSearchQuery = useDeferredValue(searchQuery.trim());
  const [contactSort, setContactSort] = useState(
    () => safeStorage.getItem('contacts.sort') || 'firstName-asc'
  );

  // Modal state
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [editContactOpen, setEditContactOpen] = useState(false);
  const [deleteContactOpen, setDeleteContactOpen] = useState(false);
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [notice, setNotice] = useState<{ text: string; id?: string } | null>(
    null
  );
  const [diet, setDiet] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [attributes, setAttributes] = useState('');
  const [age, setAge] = useState(0);
  const [detailId, setDetailId] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [bulk, setBulk] = useState<Contact[]>([]);
  const [filter, setFilter] = useState('');
  const [eventFilter, setEventFilter] = useState('');
  const [tag, setTag] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [preferences, setPreferences] = useState(
    () => safeStorage.getItem('contacts.preferences') === 'true'
  );
  const directory = useQuery({
    queryKey: ['contactHistory', user?.id],
    queryFn: () => loadDirectory(user!.id),
    enabled: !!user?.id,
  });
  const refreshInvitations = async (eventId: string) => {
    if (!user || !directory.data || directory.isFetching) {
      await directory.refetch();
      return;
    }
    const key = ['contactHistory', user.id];
    const previous = directory.data;
    try {
      const latest = await loadDirectory(user.id, previous, eventId);
      if (queryClient.getQueryData(key) === previous)
        queryClient.setQueryData(key, latest);
      else await queryClient.invalidateQueries({ queryKey: key });
    } catch {
      await directory.refetch();
    }
  };
  const [addToEventOpen, setAddToEventOpen] = useState(false);
  const [selectedContactForEvent, setSelectedContactForEvent] =
    useState<Contact | null>(null);

  // Highlight state for search navigation
  const [highlightedContactId, setHighlightedContactId] = useState<
    string | null
  >(null);
  const contactRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});

  const contactsQuery = useQuery({
    queryKey: queryKeys.contacts(user?.id ?? ''),
    queryFn: () => ContactService.getAllContacts(user!.id),
    enabled: !!user?.id,
  });

  const contacts = contactsQuery.data ?? EMPTY_CONTACTS;
  const error = contactsQuery.isError
    ? (contactsQuery.error as Error).message ||
      tr('Błąd podczas ładowania kontaktów')
    : null;

  // Spinanie stanu ładowania React Query z animacją widoku.
  // Dzięki staleTime powrót na zakładkę nie odpala refetcha → treść od razu z cache.
  useEffect(() => {
    if (contactsQuery.isLoading) {
      startLoading();
    } else {
      finishLoading();
    }
  }, [contactsQuery.isLoading, startLoading, finishLoading]);

  const limit = getPlanLimits(user?.planType as PlanType).contacts;
  const canAddContact = contacts.length < limit;
  const limitMessage = canAddContact
    ? ''
    : getContactLimitErrorMessage(user?.planType as PlanType);
  const [pendingDelete, setPendingDelete] = useState<Contact | null>(null);
  const history = directory.data?.history;
  const details = contacts.find(c => c.id === detailId);
  const tags = useMemo(
    () => Array.from(new Set(contacts.flatMap(c => c.tags ?? []))).sort(),
    [contacts]
  );
  const stats = useMemo(() => {
    const linked = contacts.filter(c => history?.has(c.id)).length;
    return [
      { id: '', title: tr('Wszystkie'), count: contacts.length },
      { id: 'linked', title: tr('Z wydarzeniami'), count: history ? linked : null },
      {
        id: 'unlinked',
        title: tr('Bez wydarzeń'),
        count: history ? contacts.length - linked : null,
      },
      {
        id: 'missing',
        title: tr('Bez telefonu'),
        count: contacts.filter(c => !c.phone).length,
      },
    ];
  }, [contacts, history]);
  const filteredAndSortedContacts = useMemo(() => {
    const matches = createContactMatcher(activeSearchQuery);
    return contacts
      .filter(c => {
        const events = history?.get(c.id);
        if (
          (filter === 'linked' && !events) ||
          (filter === 'unlinked' && events) ||
          (filter === 'missing' && c.phone)
        )
          return false;
        if (eventFilter && !events?.some(e => e.id === eventFilter))
          return false;
        if (attributes === 'phone' && !c.phone) return false;
        if (diet === 'diet' && !c.dietaryRestrictions) return false;
        if (diet === 'noDiet' && c.dietaryRestrictions) return false;
        if (favorites && !c.tags?.includes('Ulubione')) return false;
        if (
          attributes === 'complete' &&
          !(c.firstName && c.lastName && c.email && c.phone)
        )
          return false;
        if (
          attributes === 'incomplete' &&
          c.firstName &&
          c.lastName &&
          c.email &&
          c.phone
        )
          return false;
        if (age) {
          const since = new Date();
          since.setHours(0, 0, 0, 0);
          since.setDate(since.getDate() - age + 1);
          if (c.createdAt < since) return false;
        }
        if (tag && !c.tags?.includes(tag)) return false;
        return (
          !activeSearchQuery ||
          matches(
            c,
            events?.map(event => event.title)
          )
        );
      })
      .sort(createContactComparator(contactSort, history));
  }, [
    contacts,
    activeSearchQuery,
    contactSort,
    filter,
    tag,
    eventFilter,
    attributes,
    diet,
    favorites,
    age,
    history,
  ]);
  const selectedIds = useMemo(() => new Set(selection), [selection]);
  const chosen = useMemo(
    () => filteredAndSortedContacts.filter(c => selectedIds.has(c.id)),
    [filteredAndSortedContacts, selectedIds]
  );
  useEffect(() => {
    // Preserve selection across pages, never across hidden results.
    if (selection.length !== chosen.length) setSelection(chosen.map(c => c.id));
  }, [chosen, selection.length]);
  const pages = Math.max(
    1,
    Math.ceil(filteredAndSortedContacts.length / pageSize)
  );
  const current = Math.min(page, pages - 1);
  const visible = useMemo(
    () =>
      filteredAndSortedContacts.slice(
        current * pageSize,
        (current + 1) * pageSize
      ),
    [current, pageSize, filteredAndSortedContacts]
  );
  const resetFilters = useCallback(() => {
    setFilter('');
    setTag('');
    setAge(0);
    setAttributes('');
    setDiet('');
    setFavorites(false);
    setEventFilter('');
    setPage(0);
    setSearchQuery('');
  }, []);
  const filtered = !!(
    activeSearchQuery ||
    filter ||
    tag ||
    age ||
    attributes ||
    diet ||
    favorites ||
    eventFilter
  );
  const toggle = (ids: string[], checked: boolean) =>
    setSelection(old =>
      checked
        ? [...new Set([...old, ...ids])]
        : old.filter(id => !ids.includes(id))
    );

  const previousRows = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const previous = previousRows.current;
    const positions = new Map<string, number>();
    previousRows.current = positions;
    if (
      !showContent ||
      prefersReducedMotion()
    )
      return;

    // Read positions before starting animations. Limit travel for long lists.
    for (const { id } of visible) {
      const row = contactRefs.current[id];
      if (row) positions.set(id, row.offsetTop);
    }
    positions.forEach((top, id) => {
      const oldTop = previous.get(id);
      if (oldTop === undefined || oldTop === top) return;
      const distance = Math.max(-18, Math.min(18, oldTop - top));
      contactRefs.current[id]?.animate?.(
        [
          { transform: `translateY(${distance}px)` },
          { transform: 'translateY(0)' },
        ],
        { duration: 190, easing: 'cubic-bezier(.2,.8,.2,1)' }
      );
    });
  }, [visible, showContent]);

  // STABLE contact handlers - prevent unnecessary rerenders
  const handleAddContact = useCallback(() => {
    setAddContactOpen(true);
  }, []);

  const handleContactAdded = useCallback(
    (newContact: Contact) => {
      queryClient.setQueryData(
        queryKeys.contacts(user?.id ?? ''),
        (old: Contact[] = []) => [newContact, ...old]
      );
      setNotice({
        text:
          tr('Dodano kontakt: ') + newContact.firstName + ' ' + newContact.lastName,
        id: newContact.id,
      });
      setAddContactOpen(false);
    },
    [queryClient, user?.id]
  );

  const handleEditContact = useCallback((contact: Contact) => {
    setSelectedContact(contact);
    setEditContactOpen(true);
  }, []);

  const handleContactUpdated = useCallback(
    (updatedContact: Contact) => {
      queryClient.setQueryData(
        queryKeys.contacts(user?.id ?? ''),
        (old: Contact[] = []) =>
          old.map(contact =>
            contact.id === updatedContact.id ? updatedContact : contact
          )
      );
      setNotice({ text: tr('Zapisano zmiany.'), id: updatedContact.id });
      setEditContactOpen(false);
      setSelectedContact(null);
    },
    [queryClient, user?.id]
  );

  const handleDeleteContact = useCallback(
    async (contact: Contact) => {
      try {
        await ContactService.deleteContact(
          contact.id,
          (contact.updatedAt ?? contact.createdAt).getTime()
        );
        queryClient.setQueryData(
          queryKeys.contacts(user?.id ?? ''),
          (old: Contact[] = []) => old.filter(c => c.id !== contact.id)
        );
      } catch (error: any) {
        console.error('Error deleting contact:', error);
        setActionError(error?.message || tr('Błąd podczas usuwania kontaktu'));
        throw error;
      }
    },
    [queryClient, user?.id]
  );

  useEffect(() => {
    if (!pendingDelete) return;
    const timer = setTimeout(async () => {
      setIsDeleting(true);
      try {
        await handleDeleteContact(pendingDelete);
        setNotice({ text: tr('Usunięto kontakt z książki kontaktów.') });
        setSelection(old => old.filter(id => id !== pendingDelete.id));
        setDeleteContactOpen(false);
        setSelectedContact(null);
      } catch {
        setSelectedContact(pendingDelete);
        setDeleteContactOpen(true);
      } finally {
        setPendingDelete(null);
        setIsDeleting(false);
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [pendingDelete, handleDeleteContact]);

  const handleOpenDeleteModal = useCallback((contact: Contact) => {
    setSelectedContact(contact);
    setActionError(null);
    setDeleteContactOpen(true);
  }, []);

  const handleImportContacts = useCallback(() => {
    navigate('/dashboard/contacts/import');
  }, [navigate]);

  const handleConfirmDelete = () => {
    if (!selectedContact || pendingDelete) return;
    setActionError(null);
    setPendingDelete(selectedContact);
  };

  const handleCloseDeleteModal = useCallback(() => {
    if (!isDeleting) {
      setPendingDelete(null);
      setDeleteContactOpen(false);
      setSelectedContact(null);
    }
  }, [isDeleting]);

  const handleInviteToEvent = useCallback((contact: Contact) => {
    setSelectedContactForEvent(contact);
    setAddToEventOpen(true);
  }, []);

  // STABLE contact actions handler
  const handleContactAction = useCallback(
    async (action: string, contactId: string) => {
      try {
        const contact = contacts.find(c => c.id === contactId);
        if (!contact) return;

        switch (action) {
          case 'edit':
            handleEditContact(contact);
            break;
          case 'delete':
            handleOpenDeleteModal(contact);
            break;
          case 'invite':
            handleInviteToEvent(contact);
            break;
          case 'email':
            window.open(`mailto:${contact.email}`);
            break;
          case 'phone':
            if (contact.phone) {
              window.open(`tel:${contact.phone}`);
            }
            break;
        }
      } catch (error) {
        console.error('Error handling contact action:', error);
      }
    },
    [contacts, handleEditContact, handleOpenDeleteModal, handleInviteToEvent]
  );

  // Simple search handler - just updates input value
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setPage(0);
      setSearchQuery(e.target.value);
    },
    []
  );

  const handleClearSearch = useCallback(() => {
    setPage(0);
    setSearchQuery('');
    if (searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, []);

  const handleSortChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setPage(0);
      setContactSort(e.target.value);
      safeStorage.setItem('contacts.sort', e.target.value);
    },
    []
  );

  // Auto-open add modal when navigating to /add
  useEffect(() => {
    if (
      location.pathname === '/dashboard/contacts/add' &&
      !contactsQuery.isLoading
    ) {
      setAddContactOpen(canAddContact);
      // Navigate back to contacts list but keep modal open
      navigate('/dashboard/contacts', { replace: true });
    }
  }, [location.pathname, navigate, canAddContact, contactsQuery.isLoading]);

  useEffect(() => {
    const id = location.state?.highlightContactId;
    if (!id || !showContent || contactsQuery.isLoading) return;
    if (filtered) {
      resetFilters();
      return;
    }
    const index = filteredAndSortedContacts.findIndex(c => c.id === id);
    if (index >= 0) {
      setPage(Math.floor(index / pageSize));
      setHighlightedContactId(id);
    }
    navigate(location.pathname, { replace: true, state: {} });
  }, [
    location.state,
    location.pathname,
    showContent,
    contactsQuery.isLoading,
    filtered,
    resetFilters,
    filteredAndSortedContacts,
    pageSize,
    navigate,
  ]);
  useEffect(() => {
    if (!highlightedContactId) return;
    contactRefs.current[highlightedContactId]?.scrollIntoView({
      block: 'center',
    });
    const timer = setTimeout(() => setHighlightedContactId(null), 3000);
    return () => clearTimeout(timer);
  }, [highlightedContactId]);

  // Render error state - memoized
  const renderError = useCallback(
    () => (
      <div className="contacts__error-state">
        <div className="contacts__error-state-icon">
          <AlertCircle size={48} />
        </div>
        <h3 className="contacts__error-state-title">{tr('Wystąpił błąd')}</h3>
        <p className="contacts__error-state-description">{error}</p>
        <button
          onClick={() => contactsQuery.refetch()}
          className="contacts__action-btn contacts__action-btn--primary"
        >
          {tr('Spróbuj ponownie')}
        </button>
      </div>
    ),
    [error, contactsQuery]
  );

  // Render empty state - memoized
  const renderEmptyState = useCallback(
    () => (
      <div className="contacts__empty-state">
        <div className="contacts__empty-state-icon">
          <Users />
        </div>
        <h3 className="contacts__empty-state-title">
          {filtered ? tr('Nie znaleziono kontaktów') : tr('Brak kontaktów')}
        </h3>
        <p className="contacts__empty-state-description">
          {filtered
            ? tr('Zmień zapytanie lub wyczyść filtry.')
            : tr('Dodaj pierwszy kontakt lub zaimportuj listę kontaktów.')}
        </p>
        {filtered && (
          <button className="contacts__action-btn" onClick={resetFilters}>
            {tr('Pokaż wszystkie kontakty')}
          </button>
        )}
      </div>
    ),
    [filtered, resetFilters]
  );

  const renderContactsList = () => (
    <div className="contacts__list" role="list" aria-label={tr('Kontakty')}>
      <div className="contacts__columns">
        <label>
          <input
            type="checkbox"
            ref={input => {
              if (input) {
                input.indeterminate =
                  !input.checked && visible.some(c => selectedIds.has(c.id));
              }
            }}
            checked={visible.every(c => selectedIds.has(c.id))}
            onChange={e =>
              toggle(
                visible.map(c => c.id),
                e.target.checked
              )
            }
            aria-label={tr('Zaznacz stronę')}
          />{' '}
          {tr('Kontakt')}
        </label>
        <span>{tr('Telefon')}</span>
        <span>{tr('Preferencje dietetyczne')}</span>
        <span>{tr('Akcje')}</span>
      </div>
      {visible.map(contact => {
        const eventCount = history?.get(contact.id)?.length || 0;
        const reasons = matchFields(
          activeSearchQuery,
          contact,
          history?.get(contact.id)?.map(e => e.title)
        )?.filter(r => ![tr('imię lub nazwisko'), 'telefon', 'e-mail'].includes(r));
        return (
          <div
            role="listitem"
            onClick={e => {
              if (
                !(e.target as HTMLElement).closest('button,input') &&
                !window.getSelection()?.toString()
              )
                setDetailId(contact.id);
            }}
            key={contact.id}
            ref={el => {
              contactRefs.current[contact.id] = el;
            }}
            className={`contacts__card ${
              highlightedContactId === contact.id
                ? 'contacts__card--highlighted'
                : ''
            }`}
          >
            <div className="contacts__card-header">
              <input
                type="checkbox"
                checked={selectedIds.has(contact.id)}
                onChange={e => toggle([contact.id], e.target.checked)}
                aria-label={tr('Zaznacz: {{firstName}} {{lastName}}', { firstName: contact.firstName, lastName: contact.lastName })}
              />
              <div className="contacts__card-info">
                <div
                  className="contacts__contact-avatar"
                  data-tone={contact.id.charCodeAt(0) % 3}
                  aria-hidden="true"
                >
                  {contact.firstName[0]}
                  {contact.lastName[0]}
                </div>
                <div>
                  <div className="contacts__contact-name">
                    <button
                      className="contacts__name-button"
                      onClick={() => setDetailId(contact.id)}
                    >
                      <ContactMatch
                        value={contact.firstName + ' ' + contact.lastName}
                        query={activeSearchQuery}
                      />
                    </button>
                    {eventCount > 0 && (
                      <span
                        className="contacts__event-badge"
                        title={trCount(eventCount, ['Gość {{count}} wydarzenia', 'Gość {{count}} wydarzeń', 'Gość {{count}} wydarzeń'])}
                      >
                        <CalendarPlus size={10} />
                        {eventCount}
                      </span>
                    )}
                  </div>
                  <div className="contacts__contact-email" title={contact.email}>
                    <ContactMatch
                      value={contact.email}
                      query={activeSearchQuery}
                    />
                  </div>
                  {reasons?.length ? (
                    <small>{tr('Dopasowanie: {{reasons}}', { reasons: reasons.join(', ') })}</small>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="contacts__card-details">
              <div className="contacts__card-field">
                <div className="contacts__card-label">{tr('Telefon')}</div>
                <div className="contacts__card-value">
                  {contact.phone && (
                    <ContactMatch
                      value={contact.phone}
                      query={activeSearchQuery}
                    />
                  )}
                </div>
              </div>
              <div className="contacts__card-field">
                <div className="contacts__card-label">
                  {tr('Preferencje dietetyczne')}
                </div>
                <div className="contacts__card-value">
                  {contact.dietaryRestrictions || ''}
                </div>
              </div>
            </div>
            <div className="contacts__card-actions">
              <button
                onClick={() => handleContactAction('invite', contact.id)}
                className="contacts__action-btn contacts__action-btn--small contacts__action-btn--invite"
                aria-label={tr('Dodaj do wydarzenia: {{firstName}} {{lastName}}', { firstName: contact.firstName, lastName: contact.lastName })}
                title={tr('Dodaj do wydarzenia lub wyślij zaproszenie')}
              >
                <CalendarPlus size={14} />
                <span>{tr('Zaproś')}</span>
              </button>
              <button
                onClick={() => handleContactAction('edit', contact.id)}
                className="contacts__action-btn contacts__action-btn--small contacts__action-btn--edit"
                aria-label={tr('Edytuj kontakt: {{firstName}} {{lastName}}', { firstName: contact.firstName, lastName: contact.lastName })}
                title={tr('Edytuj kontakt')}
              >
                <Edit3 size={14} />
                <span>{tr('Edytuj')}</span>
              </button>
              <button
                disabled={!!pendingDelete}
                onClick={() => handleContactAction('delete', contact.id)}
                className="contacts__action-btn contacts__action-btn--small contacts__action-btn--danger"
                aria-label={tr('Usuń kontakt: {{firstName}} {{lastName}}', { firstName: contact.firstName, lastName: contact.lastName })}
                title={tr('Usuń kontakt')}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{tr('Usuń')}</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
  const contactsListPageContent = (
    <div className={viewClassName}>
      <PageHeader
        title={tr('Kontakty')}
        subtitle={
          <span className="contacts__count" aria-live="polite">
            {filtered
              ? tr('Wyniki wyszukiwania: {{length}} z {{length2}}', { length: filteredAndSortedContacts.length, length2: contacts.length })
              : tr('Kontakty w planie: {{length}} / {{value}}', { length: contacts.length, value: Number.isFinite(limit) ? limit : '∞' })}
          </span>
        }
        icon={Users}
        actions={
          <>
            <button
              className="contacts__action-btn contacts__action-btn--secondary"
              onClick={handleImportContacts}
              title={tr('Importuj kontakty z pliku CSV')}
            >
              <Upload size={20} />
              {tr('Importuj kontakty')}
            </button>
            <PlanLimitPopover
              isLimitReached={!canAddContact}
              limitMessage={limitMessage}
            >
              {canAddContact ? (
                <button
                  className="contacts__action-btn contacts__action-btn--primary"
                  onClick={handleAddContact}
                  title={tr('Dodaj nowy kontakt')}
                >
                  <Plus size={20} />
                  {tr('Dodaj kontakt')}
                </button>
              ) : (
                <button
                  className="contacts__action-btn contacts__action-btn--upgrade"
                  onClick={() => navigate('/dashboard/plan')}
                >
                  <Crown size={16} />
                  <span>{tr('Ulepsz plan')}</span>
                  <span className="pp-badge pp-badge--warning pp-badge--sm contacts__action-btn-badge">
                    {tr('Limit osiągnięty')}
                  </span>
                </button>
              )}
            </PlanLimitPopover>
          </>
        }
      />

      <DashboardViewBody
        showLoader={showLoader}
        showContent={showContent}
        loader={<DashboardViewSkeleton variant="list" />}
      >
        {notice && (
          <Feedback type="success" onClose={() => setNotice(null)}>
            <span>{notice.text}</span>
            {notice.id && (
              <button
                className="contacts__action-btn"
                onClick={() => {
                  navigate('/dashboard/contacts', {
                    replace: true,
                    state: { highlightContactId: notice.id },
                  });
                  setNotice(null);
                }}
              >
                {tr('Pokaż kontakt')}
              </button>
            )}
          </Feedback>
        )}
        <div className="contacts__summary">
          {stats.map(item => (
            <button
              key={item.id}
              disabled={item.count === null}
              aria-pressed={filter === item.id}
              onClick={() => {
                if (!item.id) resetFilters();
                else {
                  setFilter(item.id);
                  if (item.id === 'unlinked') setEventFilter('');
                }
                setPage(0);
              }}
            >
              {item.title} <strong>{item.count ?? '—'}</strong>
            </button>
          ))}
        </div>
        {directory.isError && (
          <button
            className="contacts__action-btn"
            onClick={() => directory.refetch()}
          >
            {tr('Nie udało się pobrać historii. Ponów')}
          </button>
        )}
        <div className="contacts__filters">
          <div className="contacts__search" role="search">
            <label className="contacts__search-field">
              <Search
                size={21}
                className="contacts__search-icon"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                aria-label={tr('Szukaj kontaktów')}
                placeholder={tr('Imię, nazwisko, e-mail, telefon')}
                value={searchQuery}
                onChange={handleSearchChange}
                onKeyDown={event => {
                  if (event.key === 'Escape' && searchQuery) {
                    event.preventDefault();
                    handleClearSearch();
                  }
                }}
                className="contacts__input"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <button
              type="button"
              className="contacts__clear"
              hidden={!searchQuery}
              onClick={handleClearSearch}
              title={tr('Wyczyść wyszukiwanie (Esc)')}
              aria-label={tr('Wyczyść wyszukiwanie')}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="contacts__filter-group">
            <ArrowUpDown size={17} aria-hidden="true" />
            <select
              id="contacts-sort"
              aria-label={tr('Sortowanie kontaktów')}
              name="contactsSort"
              value={contactSort}
              onChange={handleSortChange}
              className="contacts__filter-select"
            >
              {extraSorts.map(([key, label]) => (
                <option key={key} value={key}>
                  {tr(label)}
                </option>
              ))}
              {contactSortOptions.map(([field, label]) => (
                <React.Fragment key={field}>
                  <option value={`${field}-asc`}>
                    {tr(label)} {field === 'phone' ? '0–9' : 'A–Z'}
                  </option>
                  <option value={`${field}-desc`}>
                    {tr(label)} {field === 'phone' ? '9–0' : 'Z–A'}
                  </option>
                </React.Fragment>
              ))}
            </select>
          </div>
          <button
            className="contacts__action-btn contacts__filter-trigger"
            aria-expanded={showFilters}
            aria-controls="contact-filters"
            onClick={() => setShowFilters(!showFilters)}
          >
            {tr('Filtry{{value}}', { value: [attributes, eventFilter, tag, age, diet, favorites].some(Boolean)
              ? ' (' +
                [attributes, eventFilter, tag, age, diet, favorites].filter(
                  Boolean
                ).length +
                ')'
              : '' })}
          </button>
        </div>

        <div
          id="contact-filters"
          className="contacts__tools contacts__options"
          data-expanded={showFilters}
        >
          <select
            aria-label={tr('Dane kontaktu')}
            value={attributes}
            onChange={e => {
              setAttributes(e.target.value);
              setPage(0);
            }}
          >
            <option value="">{tr('Wszystkie dane')}</option>
            <option value="phone">{tr('Z telefonem')}</option>

            <option value="complete">{tr('Kompletne dane')}</option>
            <option value="incomplete">{tr('Niekompletne dane')}</option>
          </select>
          <select
            aria-label={tr('Preferencje dietetyczne')}
            value={diet}
            onChange={e => {
              setDiet(e.target.value);
              setPage(0);
            }}
          >
            <option value="">{tr('Dowolna dieta')}</option>
            <option value="diet">{tr('Z preferencjami')}</option>
            <option value="noDiet">{tr('Bez preferencji')}</option>
          </select>
          <button
            className="contacts__action-btn"
            aria-pressed={favorites}
            onClick={() => {
              setFavorites(!favorites);
              setPage(0);
            }}
          >
            {tr('Ulubione')}
          </button>

          <select
            aria-label={tr('Data dodania')}
            value={age}
            onChange={e => {
              setAge(Number(e.target.value));
              setPage(0);
            }}
          >
            <option value={0}>{tr('Dowolna data dodania')}</option>
            <option value={1}>{tr('Dzisiaj')}</option>
            <option value={7}>{tr('Ostatnie 7 dni')}</option>
            <option value={30}>{tr('Ostatnie 30 dni')}</option>
          </select>
          <select
            aria-label={tr('Wydarzenie')}
            value={eventFilter}
            onChange={e => {
              setEventFilter(e.target.value);
              if (filter === 'unlinked') setFilter('');
              setPage(0);
            }}
          >
            <option value="">{tr('Wszystkie wydarzenia')}</option>
            {directory.data?.events.map(event => (
              <option key={event.id} value={event.id}>
                {event.title}
              </option>
            ))}
          </select>
          {!!tags.length && (
            <select
              aria-label={tr('Tag')}
              value={tag}
              onChange={e => {
                setTag(e.target.value);
                setPage(0);
              }}
            >
              <option value="">{tr('Wszystkie tagi')}</option>
              {tags.map(t => (
                <option key={t}>{t}</option>
              ))}
            </select>
          )}
          {filtered && (
            <button className="contacts__action-btn" onClick={resetFilters}>
              {tr('Wyczyść filtry')}
            </button>
          )}
          <button
            className="contacts__action-btn"
            aria-pressed={preferences}
            onClick={() => {
              safeStorage.setItem('contacts.preferences', String(!preferences));
              setPreferences(!preferences);
            }}
          >
            {preferences ? tr('Ukryj dietę') : tr('Pokaż dietę')}
          </button>
        </div>
        {!!chosen.length &&
          searchQuery.trim() === activeSearchQuery &&
          createPortal(
            <div
              className="contacts__selection"
              role="group"
              aria-label={tr('Akcje dla zaznaczonych kontaktów')}
            >
              <strong aria-live="polite">
                {tr('Zaznaczono {{length}}', { length: chosen.length })}
                {chosen.length >
                  visible.filter(c => selectedIds.has(c.id)).length && (
                  <small>
                    {' '}
                    {tr('· poza stroną:')}{' '}
                    {chosen.length -
                      visible.filter(c => selectedIds.has(c.id)).length}
                  </small>
                )}
              </strong>
              <button
                className="contacts__action-btn contacts__action-btn--primary"
                onClick={() => setBulk(chosen)}
              >
                {tr('Dodaj do wydarzenia')}
              </button>
              <button
                className="contacts__action-btn"
                aria-label={tr('Odznacz wszystkie kontakty')}
                title={tr('Odznacz wszystkie kontakty')}
                onClick={() => setSelection([])}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>,
            document.body
          )}
        {!!filteredAndSortedContacts.length && (
          <div className="contacts__tools contacts__select-results">
            <button
              className="contacts__action-btn"
              onClick={() =>
                setSelection(filteredAndSortedContacts.map(c => c.id))
              }
            >
              {tr('Zaznacz wszystkie wyniki ({{length}})', { length: filteredAndSortedContacts.length })}
            </button>
          </div>
        )}
        <div
          className="contacts__content"
          data-diet={preferences}
          aria-busy={activeSearchQuery !== searchQuery.trim()}
        >
          {error && renderError()}
          {!error &&
            filteredAndSortedContacts.length === 0 &&
            renderEmptyState()}
          {!error &&
            filteredAndSortedContacts.length > 0 &&
            renderContactsList()}
        </div>
        {!error && !!filteredAndSortedContacts.length && (
          <div className="contacts__tools">
            <label>
              {tr('Na stronie')}{' '}
              <select
                value={pageSize}
                onChange={e => {
                  setPageSize(Number(e.target.value));
                  setPage(0);
                }}
              >
                {[25, 50, 100].map(n => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <button
              className="contacts__action-btn"
              disabled={!current}
              onClick={() => setPage(current - 1)}
            >
              {tr('Wstecz')}
            </button>
            <span aria-live="polite">
              {current + 1} / {pages}
            </span>
            <button
              className="contacts__action-btn"
              disabled={current >= pages - 1}
              onClick={() => setPage(current + 1)}
            >
              {tr('Dalej')}
            </button>
          </div>
        )}
      </DashboardViewBody>
    </div>
  );

  return (
    <>
      <Suspense fallback={<ContactsRouteFallback />}>
        <Routes>
          <Route index element={contactsListPageContent} />
          <Route path="add" element={contactsListPageContent} />
          <Route path="import" element={<ImportContacts />} />
        </Routes>
      </Suspense>

      {details && (
        <ContactDetails
          contact={details}
          onFavorite={async () => {
            const tags = details.tags ?? [];
            const next = tags.includes('Ulubione')
              ? tags.filter(t => t !== 'Ulubione')
              : [...tags, 'Ulubione'];
            const saved = await ContactService.updateContact(
              details.id,
              { tags: next },
              (details.updatedAt ?? details.createdAt).getTime()
            );
            handleContactUpdated(saved);
          }}
          events={history ? (history.get(details.id) ?? []) : undefined}
          onClose={() => setDetailId('')}
          onAction={handleContactAction}
        />
      )}
      {bulk.length > 0 && (
        <Suspense fallback={null}>
          <AddContactToEvent
            open
            contact={bulk[0]}
            history={history}
            availableEvents={directory.data?.events}
            group={bulk}
            onPartial={(failed, eventId) => {
              setSelection(failed.map(c => c.id));
              void refreshInvitations(eventId);
            }}
            onClose={() => setBulk([])}
            onSuccess={(summary, eventId) => {
              setNotice({ text: summary });
              setSelection([]);
              void refreshInvitations(eventId);
            }}
          />
        </Suspense>
      )}
      {addContactOpen && (
        <Suspense fallback={null}>
          <AddContact
            open={addContactOpen}
            onClose={() => setAddContactOpen(false)}
            onContactAdded={handleContactAdded}
          />
        </Suspense>
      )}

      {editContactOpen && selectedContact && (
        <Suspense fallback={null}>
          <EditContactModal
            open={editContactOpen}
            contact={selectedContact}
            onClose={() => {
              setEditContactOpen(false);
              setSelectedContact(null);
            }}
            onContactUpdated={handleContactUpdated}
          />
        </Suspense>
      )}

      {deleteContactOpen && selectedContact && (
        <Suspense fallback={null}>
          <DeleteContactModal
            open={deleteContactOpen}
            contact={selectedContact}
            onClose={handleCloseDeleteModal}
            onConfirm={handleConfirmDelete}
            eventCount={history?.get(selectedContact.id)?.length ?? 0}
            pending={!!pendingDelete}
            error={actionError}
            isDeleting={isDeleting}
          />
        </Suspense>
      )}

      {selectedContactForEvent && addToEventOpen && (
        <Suspense fallback={null}>
          <AddContactToEvent
            open={addToEventOpen}
            onClose={() => {
              setAddToEventOpen(false);
              setSelectedContactForEvent(null);
            }}
            history={history}
            availableEvents={directory.data?.events}
            contact={selectedContactForEvent}
            onSuccess={(summary, eventId) => {
              setNotice({ text: summary });
              setAddToEventOpen(false);
              setSelectedContactForEvent(null);
              void refreshInvitations(eventId);
            }}
          />
        </Suspense>
      )}
    </>
  );
};

export default Contacts;
