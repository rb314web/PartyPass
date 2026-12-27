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
    accepted: 'Potwierdzono',
    declined: 'Odmowa',
    pending: 'Oczekuje',
    maybe: 'Może',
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
      setMessage('Skopiowano do schowka.');
    } catch {
      setMessage('Nie udało się skopiować. Zaznacz tekst ręcznie.');
    }
  }
  const favorite = contact.tags?.includes('Ulubione') ?? false;
  const favoriteLabel = favorite ? 'Usuń z ulubionych' : 'Dodaj do ulubionych';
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
        <strong>Szczegóły kontaktu</strong>
        <button onClick={onClose} aria-label="Zamknij">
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
              setMessage('Nie udało się zmienić ulubionych.');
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
            ['Telefon', contact.phone, Phone],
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
                  aria-label={`Kopiuj ${value}`}
                  title={`Kopiuj: ${label}`}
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
            ['invite', 'Zaproś', CalendarPlus],
            ['edit', 'Edytuj', Pencil],
            ['delete', 'Usuń', Trash2],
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
          Preferencje dietetyczne
        </h3>
        <p>{contact.dietaryRestrictions || 'Brak informacji'}</p>
      </section>
      <section>
        <h3>
          <Tags />
          Tagi
        </h3>
        {contact.tags?.length ? (
          <div className="tags">
            {contact.tags.map(tag => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        ) : (
          <p>Brak tagów</p>
        )}
      </section>
      <section>
        <h3>
          <NotebookText />
          Notatki
        </h3>
        <p>{contact.notes || 'Brak notatek'}</p>
      </section>
      <section>
        <h3>
          <CalendarDays />
          Historia wydarzeń {events && <span>{events.length}</span>}
        </h3>
        {events?.length ? (
          <>
            <p>
              Potwierdzone wydarzenia:{' '}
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
                  <time>{event.date.toLocaleDateString('pl-PL',{timeZone:eventZone(event.timeZone)})}</time>
                </div>
                {event.response && (
                  <p>
                    {labels[event.response.status]} ·{' '}
                    {event.response.seats === 2 ? '2 osoby' : '1 osoba'}
                    {event.response.sentAt && (
                      <span>
                        Wysłano:{' '}
                        {event.response.sentAt.toLocaleDateString('pl-PL')}
                      </span>
                    )}
                    {event.response.respondedAt && (
                      <span>
                        Odpowiedź:{' '}
                        {event.response.respondedAt.toLocaleDateString('pl-PL')}
                      </span>
                    )}
                    {event.response.eventNotes && (
                      <span>
                        Notatka organizatora: {event.response.eventNotes}
                      </span>
                    )}
                    {event.response.reply && (
                      <span>Wiadomość gościa: {event.response.reply}</span>
                    )}
                    {event.response.diet && (
                      <span>Dieta na wydarzeniu: {event.response.diet}</span>
                    )}
                  </p>
                )}
              </article>
            ))}
          </>
        ) : (
          <p>{events ? 'Brak wydarzeń' : 'Historia jest niedostępna.'}</p>
        )}
      </section>
      <section>
        <p>
          Dodano: {contact.createdAt.toLocaleDateString('pl-PL')}
          {contact.updatedAt && (
            <>
              <br />
              Ostatnia zmiana: {contact.updatedAt.toLocaleString('pl-PL')}
            </>
          )}
        </p>
      </section>
    </dialog>
  );
}
