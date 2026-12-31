import { tr } from '../../../i18n/tr';
import { getIntlLocale } from '../../../utils/locale';
import {eventZone} from '../../../utils/eventWallTime';
import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Copy,
  Star,
  Mail,
  Phone,
  CalendarPlus,
  Pencil,
  Trash2,
  Utensils,
  Tags,
  NotebookText,
  CalendarDays,
} from 'lucide-react';
import type { HistoryEntry } from './directory';
import { useNavigate } from 'react-router-dom';
import type { Contact } from '../../../types';

interface Props {
  contact: Contact;
  events?: HistoryEntry[];
  onClose: () => void;
  onFavorite: () => Promise<void>;
  onAction: (action: string, id: string) => void;
}

export default function ContactDetails({
  contact,
  events,
  onClose,
  onFavorite,
  onAction,
}: Props) {
  const navigate = useNavigate();
  const labels = {
    accepted: tr('Potwierdzono'),
    declined: tr('Odmowa'),
    pending: tr('Oczekuje'),
    maybe: tr('Może'),
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(tr('Skopiowano do schowka.'));
    } catch {
      setMessage(tr('Nie udało się skopiować. Zaznacz tekst ręcznie.'));
    }
  }
  const favorite = contact.tags?.includes('Ulubione') ?? false;
  const favoriteLabel = favorite ? tr('Usuń z ulubionych') : tr('Dodaj do ulubionych');
  return (
    <dialog
      ref={dialog}
      className="contacts__drawer"
      aria-labelledby="contact-title"
      onCancel={onClose}
      onClick={e => {
        if (
          e.target === dialog.current &&
          e.clientX < dialog.current.getBoundingClientRect().left
        )
          onClose();
      }}
    >
      <header>
        <strong>{tr('Szczegóły kontaktu')}</strong>
        <button onClick={onClose} aria-label={tr('Zamknij')}>
          <X size={20} />
        </button>
      </header>
      <div className="profile">
        <span className="initials" aria-hidden="true">
          {contact.firstName[0]}
          {contact.lastName[0]}
        </span>
        <h2 id="contact-title">
          {contact.firstName} {contact.lastName}
        </h2>
        <button
          className="favorite"
          title={favoriteLabel}
          aria-label={favoriteLabel}
          aria-pressed={favorite}
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onFavorite();
              setMessage('');
            } catch {
              setMessage(tr('Nie udało się zmienić ulubionych.'));
            } finally {
              setSaving(false);
            }
          }}
        >
          <Star size={20} fill={favorite ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="channels">
        {(
          [
            ['E-mail', contact.email, Mail],
            [tr('Telefon'), contact.phone, Phone],
          ] as const
        ).map(
          ([label, value, Icon]) =>
            value && (
              <div key={label}>
                <Icon size={18} aria-hidden="true" />
                <div>
                  <small>{label}</small>
                  {value}
                </div>
                <button
                  onClick={() => copy(value)}
                  aria-label={tr('Kopiuj {{value}}', { value })}
                  title={tr('Kopiuj: {{label}}', { label })}
                >
                  <Copy size={16} />
                </button>
              </div>
            )
        )}
      </div>
      <div role="status">{message}</div>
      <div className="actions">
        {(
          [
            ['invite', tr('Zaproś'), CalendarPlus],
            ['edit', tr('Edytuj'), Pencil],
            ['delete', tr('Usuń'), Trash2],
          ] as const
        ).map(([key, title, Icon]) => (
          <button
            key={key}
            className={key}
            onClick={() => {
              onClose();
              onAction(key, contact.id);
            }}
          >
            <Icon size={17} />
            {title}
          </button>
        ))}
      </div>
      <section>
        <h3>
          <Utensils />
          {tr('Preferencje dietetyczne')}
        </h3>
        <p>{contact.dietaryRestrictions || tr('Brak informacji')}</p>
      </section>
      <section>
        <h3>
          <Tags />
          {tr('Tagi')}
        </h3>
        {contact.tags?.length ? (
          <div className="tags">
            {contact.tags.map(tag => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        ) : (
          <p>{tr('Brak tagów')}</p>
        )}
      </section>
      <section>
        <h3>
          <NotebookText />
          {tr('Notatki')}
        </h3>
        <p>{contact.notes || tr('Brak notatek')}</p>
      </section>
      <section>
        <h3>
          <CalendarDays />
          {tr('Historia wydarzeń')} {events && <span>{events.length}</span>}
        </h3>
        {events?.length ? (
          <>
            <p>
              {tr('Potwierdzone wydarzenia:')}{' '}
              {events.filter(e => e.response?.status === 'accepted').length}
            </p>
            {events.map(event => (
              <article key={event.id} className="contacts__history">
                <div className="event">
                  <button
                    onClick={() => {
                      onClose();
                      navigate('/dashboard/events/' + event.id);
                    }}
                  >
                    {event.title}
                  </button>
                  <time>{event.date.toLocaleDateString(getIntlLocale(),{timeZone:eventZone(event.timeZone)})}</time>
                </div>
                {event.response && (
                  <p>
                    {labels[event.response.status]} ·{' '}
                    {event.response.seats === 2 ? tr('2 osoby') : tr('1 osoba')}
                    {event.response.sentAt && (
                      <span>
                        {tr('Wysłano:')}{' '}
                        {event.response.sentAt.toLocaleDateString(getIntlLocale())}
                      </span>
                    )}
                    {event.response.respondedAt && (
                      <span>
                        {tr('Odpowiedź:')}{' '}
                        {event.response.respondedAt.toLocaleDateString(getIntlLocale())}
                      </span>
                    )}
                    {event.response.eventNotes && (
                      <span>
                        {tr('Notatka organizatora: {{eventNotes}}', { eventNotes: event.response.eventNotes })}
                      </span>
                    )}
                    {event.response.reply && (
                      <span>{tr('Wiadomość gościa: {{reply}}', { reply: event.response.reply })}</span>
                    )}
                    {event.response.diet && (
                      <span>{tr('Dieta na wydarzeniu: {{diet}}', { diet: event.response.diet })}</span>
                    )}
                  </p>
                )}
              </article>
            ))}
          </>
        ) : (
          <p>{events ? tr('Brak wydarzeń') : tr('Historia jest niedostępna.')}</p>
        )}
      </section>
      <section>
        <p>
          {tr('Dodano: {{createdAt}}', { createdAt: contact.createdAt.toLocaleDateString(getIntlLocale()) })}
          {contact.updatedAt && (
            <>
              <br />
              {tr('Ostatnia zmiana: {{updatedAt}}', { updatedAt: contact.updatedAt.toLocaleString(getIntlLocale()) })}
            </>
          )}
        </p>
      </section>
    </dialog>
  );
}
