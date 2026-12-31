import { tr } from '../../../../i18n/tr';
import React from 'react';
import { Copy, Download, Eye, Users } from 'lucide-react';
import { GuestInvitation } from '../../../../types';
import {
  FILTER_OPTIONS,
  formatLastSent,
  normalizePhone,
  GuestFilter,
  STATUS_LABELS,
} from './invitationManagerUtils';

interface GuestListPanelProps {
  sms: boolean;
  emailKind?: 'invitation' | 'reminder';
  sending: boolean;
  visible: GuestInvitation[];
  selectedIds: string[];
  totalCount: number;
  filter: GuestFilter;
  filterCounts: Record<GuestFilter, number>;
  hasSelectable: boolean;
  allVisibleSelected: boolean;
  onFilterChange: (filter: GuestFilter) => void;
  onToggleGuest: (id: string) => void;
  onToggleAllVisible: () => void;
  onPreview: (token: string) => void;
  onCopy: (url: string) => void;
  onDownloadQr: (guest: GuestInvitation) => void;
}

const GuestListPanel: React.FC<GuestListPanelProps> = ({
  sending,
  emailKind,
  sms,
  visible,
  selectedIds,
  totalCount,
  filter,
  filterCounts,
  hasSelectable,
  allVisibleSelected,
  onFilterChange,
  onToggleGuest,
  onToggleAllVisible,
  onPreview,
  onCopy,
  onDownloadQr,
}) => (
  <section className="inv-modal__panel inv-modal__panel--guests">
    <div className="inv-modal__panel-head">
      <h3>
        <Users size={18} aria-hidden />
        {tr('Goście')}
        <span className="inv-modal__muted">
          {selectedIds.length}/{totalCount}
        </span>
      </h3>
      <button
        type="button"
        className="inv-modal__link-btn"
        disabled={sending || !hasSelectable}
        onClick={onToggleAllVisible}
      >
        {allVisibleSelected ? tr('Odznacz widocznych') : tr('Zaznacz widocznych')}
      </button>
    </div>

    <div className="inv-modal__chips" role="tablist" aria-label={tr('Filtr gości')}>
      {FILTER_OPTIONS.map(option => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={filter === option.id}
          className={`inv-modal__chip${filter === option.id ? ' is-active' : ''}`}
          onClick={() => onFilterChange(option.id)}
        >
          {option.label}
          <span className="inv-modal__chip-count">{filterCounts[option.id]}</span>
        </button>
      ))}
    </div>

    <div className="inv-modal__list" role="list">
      {visible.length === 0 ? (
        <p className="inv-modal__empty">{tr('Brak gości dla wybranego filtra.')}</p>
      ) : (
        visible.map(guest => {
          const invalidPhone = sms && !normalizePhone(guest.phone);
          const state = emailKind && guest.manualEmail?.[emailKind]?.status;
          const checked = selectedIds.includes(guest.eventGuestId);
          return (
            <article
              key={guest.eventGuestId}
              role="listitem"
              className={`inv-modal__row${checked ? ' is-selected' : ''}`}
            >
              <input
                type="checkbox"
                className="inv-modal__check"
                disabled={sending || state === 'pending' || invalidPhone}
                checked={checked}
                onChange={() => onToggleGuest(guest.eventGuestId)}
                aria-label={tr('Zaznacz {{firstName}} {{lastName}}', { firstName: guest.firstName, lastName: guest.lastName })}
              />

              <div className="inv-modal__row-main">
                <div className="inv-modal__row-top">
                  <span className="inv-modal__name">
                    {guest.firstName} {guest.lastName}
                  </span>
                  <span
                    className={`inv-modal__badge inv-modal__badge--${guest.status}`}
                  >
                    {STATUS_LABELS[guest.status]}
                  </span>
                </div>
                <p className="inv-modal__contact">
                  {guest.email?.trim() || (
                    <span className="inv-modal__warn">{tr('Brak e-mail')}</span>
                  )}
                  {guest.phone?.trim() ? ` · ${guest.phone}` : ''}
                </p>
                {invalidPhone && (
                  <p className="inv-modal__warn">
                    {guest.phoneConflict
                      ? tr('Rozbieżne numery. Potwierdź telefon na liście gości wydarzenia.')
                      : guest.phone?.trim() ? tr('Popraw numer telefonu w kontaktach.') : tr('Brak numeru telefonu.')}
                  </p>
                )}
                {guest.latestAttempt && (
                  <p className="inv-modal__sent">
                    {guest.latestAttempt.channel === 'sms' ? 'SMS' : 'E-mail'} · {' '}
                    {guest.latestAttempt.status === 'processing' ? tr('oczekuje na potwierdzenie') : guest.latestAttempt.status === 'sent' ? tr('przyjęto') : guest.latestAttempt.status === 'failed' ? tr('błąd') : tr('pominięto')}
                    {' · '}{formatLastSent(guest.latestAttempt.sentAt)}
                  </p>
                )}
                {state === 'pending' && <p>{tr('Wysyłka trwa lub wynik jest nieznany.')}</p>}
                {state === 'sent' && !guest.lastInvitationSentAt && <p>{tr('Wysłano e-mail.')}</p>}
                {guest.lastInvitationSentAt && guest.latestAttempt?.status !== 'sent' && (
                  <p className="inv-modal__sent">
                    {tr('Ostatnia wysyłka: {{formatLastSent}}', { formatLastSent: formatLastSent(guest.lastInvitationSentAt) })}
                  </p>
                )}
              </div>

              <div className="inv-modal__row-tools">
                <button
                  type="button"
                  className="inv-modal__icon-btn"
                  title={tr('Podgląd QR')}
                  onClick={() => onPreview(guest.rsvpToken)}
                >
                  <Eye size={15} />
                </button>
                <button
                  type="button"
                  className="inv-modal__icon-btn"
                  title={tr('Kopiuj link RSVP')}
                  onClick={() => onCopy(guest.rsvpUrl)}
                >
                  <Copy size={15} />
                </button>
                <button
                  type="button"
                  className="inv-modal__icon-btn"
                  title={tr('Pobierz QR')}
                  onClick={() => onDownloadQr(guest)}
                >
                  <Download size={15} />
                </button>
              </div>
            </article>
          );
        })
      )}
    </div>
  </section>
);

export default GuestListPanel;
