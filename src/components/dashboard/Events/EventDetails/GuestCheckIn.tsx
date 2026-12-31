import { tr } from '../../../../i18n/tr';
import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  ScanLine,
  Search,
  CheckCircle2,
} from 'lucide-react';
import jsQR from 'jsqr';
import type { FirebaseEvent } from '../../../../types/firebase';
import type { EventGuest, Contact, Event } from '../../../../types';
import {
  getInvitedSeatCount,
  getPartyDisplayLabel,
  aggregateRsvpCountsFromGuests,
  formatRsvpParticipants,
} from '../../../../utils/partyInvitationUtils';
import Modal from '../../../common/Modal/Modal';
import { getGuestStatusLabel } from './eventStatusHelpers';
import { identifyInvitation, saveArrival, watchArrivals } from './arrivalService';
import './GuestCheckIn.scss';

type Guest = EventGuest & { contact: Contact };
type Props = { event: Event; guests: Guest[]; onGuests: (guests: Guest[]) => void; onEvent?: (data: FirebaseEvent | null) => void; onClose: () => void };
const name = (g: Guest) =>
  getPartyDisplayLabel(g) ||
  [g.contact.firstName, g.contact.lastName].join(' ');
function decode(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1200 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(pixels.data, pixels.width, pixels.height)?.data;
}

function CameraReader({
  onRead,
  onError,
}: {
  onRead: (value: string) => void;
  onError: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onRead, onError });
  callbacks.current = { onRead, onError };
  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    let timer: number;
    const stop = () => {
      stream?.getTracks().forEach(track => track.stop());
      window.clearTimeout(timer);
    };
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active || !ref.current) {
          stop();
          return;
        }
        const video = ref.current;
        video.srcObject = stream;
        await video.play();
        function read() {
          if (!active) return;
          try {
            const value =
              video.readyState >= 2 &&
              decode(video, video.videoWidth, video.videoHeight);
            if (value) {
              stop();
              callbacks.current.onRead(value);
              return;
            }
            timer = window.setTimeout(read, 300);
          } catch {
            stop();
            callbacks.current.onError();
          }
        }
        read();
      } catch {
        stop();
        if (active) callbacks.current.onError();
      }
    }
    void start();
    return () => {
      active = false;
      stop();
    };
  }, []);
  return <video muted playsInline ref={ref} aria-label={tr('Podgląd aparatu')} />;
}

export default function GuestCheckIn({ event, guests, onGuests, onEvent, onClose }: Props) {
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState<Guest | null>(null);
  const [cancelled, setCancelled] = useState(event.status === 'cancelled');
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState('all');
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | Guest>('');
  const [failed, setFailed] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const latestGuests = useRef(guests);
  useEffect(
    () => watchArrivals(event.id, rows => {
      latestGuests.current = rows;
      onGuests(rows);
      setReady(true);
      setFailed(false);
    }, () => setFailed(true), data => {
      setCancelled(data?.status === 'cancelled');
      onEvent?.(data);
    }),
    [event.id, onGuests, onEvent]
  );
  const roster = React.useMemo(() => guests.filter(g => !g.invitationConflict), [guests]);
  const currentSelection = selected && roster.find(g =>
    g.id === selected.id && (g.partyVersion ?? 0) === (selected.partyVersion ?? 0)
  );
  useEffect(() => {
    if (cancelled || failed) {
      setCamera(false);
      setSelected(null);
      setMessage('');
    } else if (selected && !currentSelection) {
      setSelected(null);
      setMessage(tr('Zaproszenie zmieniło się. Zeskanuj aktualny kod ponownie.'));
    }
  }, [cancelled, failed, selected, currentSelection]);
  const saved = typeof message === 'string' ? undefined : roster.find(g =>
    g.id === message.id && (g.partyVersion ?? 0) === (message.partyVersion ?? 0)
  );
  const notice = typeof message !== 'string'
    ? saved
      ? tr('{{name}} · na miejscu: {{value}}', { name: name(saved), value: saved.checkedInCount ?? 0 })
      : tr('Lista się zmieniła. Sprawdź aktualne dane.')
    : message || (currentSelection
      ? (currentSelection.checkedInCount ?? 0) > 0
        ? tr('Wejście już odnotowane. Sprawdź liczbę osób.')
        : tr('Znaleziono zaproszenie. Potwierdź liczbę osób na miejscu.')
      : '');
  const total = roster.reduce((n, g) => n + (g.checkedInCount ?? 0), 0);
  const seats = React.useMemo(() => aggregateRsvpCountsFromGuests(guests).guestCount, [guests]);
  const disputed = seats - roster.reduce((n, g) => n + getInvitedSeatCount(g), 0);
  const visible = roster.filter(g => {
    if (selected) return g === currentSelection;
    const n = g.checkedInCount ?? 0;
    if (filter === 'in' && !n) return false;
    if (filter === 'out' && n >= getInvitedSeatCount(g)) return false;
    return [name(g), g.contact.email, g.contact.phone]
      .join(' ')
      .toLocaleLowerCase('pl')
      .includes(term.trim().toLocaleLowerCase('pl'));
  });

  async function scan(source: string | File) {
    setCamera(false);
    setSelected(null);
    setBusy(true);
    const initialGuests = latestGuests.current;
    setMessage(tr('Sprawdzam kod…'));
    try {
      let value: string | undefined;
      if (typeof source === 'string') value = source;
      else {
        const image = await createImageBitmap(source);
        try {
          value = decode(image, image.width, image.height);
        } finally {
          image.close();
        }
      }
      if (!value) {
        setMessage(tr('Nie znaleziono kodu QR na zdjęciu.'));
        return;
      }
      const id = await identifyInvitation(event.id, value);
      const match = latestGuests.current.find(g => g.id === id && !g.invitationConflict);
      if (!id || !match) {
        setMessage(tr('Kod nie pasuje do listy gości tego wydarzenia.'));
        return;
      }
      const initial = initialGuests.find(g => g.id === id && !g.invitationConflict);
      if (!initial || (initial.partyVersion ?? 0) !== (match.partyVersion ?? 0)) {
        setMessage(tr('Zaproszenie zmieniło się. Zeskanuj aktualny kod ponownie.'));
        return;
      }
      setSelected(match);
      setMessage('');
    } catch (error) {
      setMessage(
        error instanceof TypeError
          ? tr('Nieprawidłowy kod zaproszenia.')
          : tr('Nie udało się odczytać kodu. Spróbuj ponownie.')
      );
    } finally {
      setBusy(false);
    }
  }
  async function change(g: Guest, old: number, n: number) {
    setBusy(true);
    try {
      const ok = await saveArrival(event.id, g.id, old, n, g.partyVersion ?? 0);
      setMessage(
        ok
          ? g
          : tr('Lista się zmieniła. Sprawdź aktualne dane przed ponownym zapisem.')
      );
    } catch {
      setMessage(tr('Nie udało się zapisać obecności. Sprawdź połączenie.'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={tr('Wejście na wydarzenie')}
      icon={<ScanLine />}
      size="lg"
    >
      <div className="guest-entry">
        <header>
          <strong>{event.title}</strong>
          <span>
            {tr('Na miejscu')}{' '}
            <b>
              {total} / {seats}
            </b>
          </span>
        </header>
        <p>
          {tr('Kod RSVP wyszukuje zaproszenie. Oznaczenie obecności nie zmienia odpowiedzi gościa.')}
        </p>
        {ready && disputed > 0 && (
          <p role="alert">
            {tr('Nierozstrzygnięte miejsca: {{disputed}}. Aby oznaczyć ich obecność, zamknij okno i wybierz „Sprawdź zaproszenia”.', { disputed })}
          </p>
        )}
        {failed ? (
          <p role="alert">{tr('Nie można odświeżyć listy. Otwórz ją ponownie.')}</p>
        ) : cancelled ? (
          <p role="alert">{tr('Wydarzenie odwołane. Rejestracja wejść jest wstrzymana.')}</p>
        ) : !ready ? (
          <p role="status">{tr('Ładowanie listy…')}</p>
        ) : (
          <>
            <div className="guest-entry__tools">
              <button
                type="button"
                className="pp-btn pp-btn--primary"
                disabled={busy}
                onClick={() => {
                  setCamera(!camera);
                  setSelected(null);
                  setMessage('');
                }}
              >
                <Camera size={17} />
                {camera ? tr('Wyłącz aparat') : tr('Skanuj QR')}
              </button>
              <button
                type="button"
                className="pp-btn pp-btn--outline"
                disabled={busy}
                onClick={() => {
                  setCamera(false);
                  file.current?.click();
                }}
              >
                <ImagePlus size={17} />
                {tr('Wczytaj obraz')}
              </button>
              <input
                ref={file}
                type="file"
                accept="image/*"
                hidden
                aria-label={tr('Obraz z kodem QR')}
                onChange={e => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void scan(f);
                }}
              />
            </div>
            {camera && (
              <CameraReader
                onRead={scan}
                onError={() => {
                  setCamera(false);
                  setMessage(
                    tr('Brak dostępu do aparatu. Wczytaj obraz lub wyszukaj gościa.')
                  );
                }}
              />
            )}
            {selected ? (
              <button
                className="pp-btn pp-btn--outline"
                onClick={() => {
                  setSelected(null);
                  setMessage('');
                  setFilter('all');
                  setTerm('');
                }}
              >
                {tr('Wróć do pełnej listy')}
              </button>
            ) : (
              <div className="guest-entry__tools">
                <label>
                  <Search size={16} />
                  <input
                    aria-label={tr('Szukaj na liście wejść')}
                    type="search"
                    value={term}
                    placeholder={tr('Imię, e-mail lub telefon')}
                    onChange={e => setTerm(e.target.value)}
                  />
                </label>
                <select
                  aria-label={tr('Obecność')}
                  value={filter}
                  onChange={e => setFilter(e.target.value)}
                >
                  <option value="all">{tr('Wszyscy')}</option>
                  <option value="in">{tr('Na miejscu')}</option>
                  <option value="out">{tr('Jeszcze nie wszyscy')}</option>
                </select>
              </div>
            )}
            <div role="status">{notice}</div>
            {!visible.length && <p>{tr('Brak pasujących gości.')}</p>}
            {visible.map(g => {
              const n = g.checkedInCount ?? 0;
              const max = getInvitedSeatCount(g);
              const participants = max > 1 && formatRsvpParticipants(g);
              return (
                <div key={g.id} className="guest-entry__row">
                  <div>
                    <strong>{name(g)}</strong>
                    <small>{g.contact.email}</small>
                    {g.missingInvitationDate && <small>{tr('Brak daty zaproszenia')}</small>}
                    {g.ambiguousCompanion && <small>{tr('Możliwy dodatkowy wpis. Sprawdź przed oznaczeniem wejścia.')}</small>}
                    <small>
                      {tr('RSVP · {{getGuestStatusLabel}}', { getGuestStatusLabel: getGuestStatusLabel(g.status) })}
                      {tr('{{value}} · Na miejscu {{n}}/{{max}}', { value: participants && ` · ${participants}`, n, max })}
                    </small>
                  </div>
                  <div className="guest-entry__tools">
                    {Array.from({ length: max + 1 }, (_, i) => (
                      <button
                        type="button"
                        key={i}
                        className="pp-btn pp-btn--outline"
                        aria-pressed={n === i}
                        disabled={
                          busy ||
                          camera ||
                          i === n
                        }
                        onClick={() => change(g, n, i)}
                      >
                        {i === n && <CheckCircle2 size={15} />}
                        {i === 0
                          ? n
                            ? tr('Cofnij')
                            : tr('Nieobecny')
                          : max === 1
                            ? tr('Na miejscu')
                            : i === 1
                              ? tr('1 osoba')
                              : tr('2 osoby')}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </Modal>
  );
}
