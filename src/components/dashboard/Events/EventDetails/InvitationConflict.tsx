import { tr } from '../../../../i18n/tr';
import { getIntlLocale } from '../../../../utils/locale';
import React, { useState } from 'react';
import { EventGuest } from '../../../../types';
import { eventCommand } from '../../../../services/firebase/eventCommand';
import { getPartyDisplayLabel } from '../../../../utils/partyInvitationUtils';
import Modal from '../../../common/Modal/Modal';

export default function InvitationConflict({
  guests,
  refresh,
  onStale,
}: {
  guests: EventGuest[];
  refresh: () => Promise<void>;
  onStale?: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const candidates = guests.filter(g => g.invitationConflict);
  const seats = candidates[0]?.invitationConflict?.seats;
  if (!seats) return null;
  const matches = candidates
    .map(g => [g.id, g.invitationConflict!.mainId])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const hidden = candidates.filter(g => !selected.includes(g.id));
  const invalidPair =
    selected.length === seats &&
    new Set(hidden.map(g => g.invitationConflict!.mainId)).size !==
      hidden.length;
  const save = async () => {
    if (busy || selected.length !== seats || invalidPair) return;
    if (!candidates[0].invitationConflict?.revision) {
      setError(tr('Odśwież listę przed zatwierdzeniem wyboru.'));
      return;
    }
    setBusy(true);
    try {
      await eventCommand('resolveGuestConflict', {
        eventId: candidates[0].eventId,
        matches,
        revision: candidates[0].invitationConflict?.revision,
        keep: selected,
      });
      setOpen(false);
      await refresh();
    } catch (e) {
      if ((e as { code?: string })?.code === 'functions/aborted' && onStale) {
        setOpen(false);
        setSelected([]);
        await refresh();
        onStale(tr('Zaproszenia zmieniły się. Sprawdź listę i wybierz ponownie.'));
        return;
      }
      setError(
        e instanceof Error ? e.message : tr('Nie udało się zapisać wyboru.')
      );
      setSelected([]);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p role="status">
        {tr('Część wpisów może powtarzać osoby towarzyszące. Ich linki RSVP czekają na weryfikację.')}{' '}
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={() => {
            setOpen(true);
            setError('');
            setSelected([]);
          }}
        >
          {tr('Sprawdź zaproszenia')}
        </button>
      </p>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        closeDisabled={busy}
        title={tr('Które wpisy są osobnymi zaproszeniami?')}
        footer={
          <>
            <button
              type="button"
              className="pp-btn pp-btn--outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {tr('Anuluj')}
            </button>
            <button
              type="button"
              className="pp-btn pp-btn--primary"
              disabled={busy || selected.length !== seats || invalidPair}
              onClick={save}
            >
              {tr('Zatwierdź wybór')}
            </button>
          </>
        }
      >
        <p>
          {tr('Zaznacz osobne zaproszenia. Wybrano {{length}} z {{seats}}.', { length: selected.length, seats })}
        </p>
        {candidates.map(g => {
          const main = guests.find(
            item => item.id === g.invitationConflict?.mainId
          );
          const checked = selected.includes(g.id);
          return (
            <p key={g.id}>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={busy || (!checked && selected.length >= seats)}
                  onChange={() =>
                    setSelected(
                      checked
                        ? selected.filter(id => id !== g.id)
                        : [...selected, g.id]
                    )
                  }
                />{' '}
                {g.firstName} {g.lastName} ·{' '}
                {g.invitedAt.toLocaleString(getIntlLocale())}
                <br />
                <small>{tr('Identyfikator wpisu {{id}}', { id: g.id })}</small>
                <br />
                {tr('Możliwe powtórzenie w zaproszeniu „{{value}}”', { value: main ? getPartyDisplayLabel(main) : tr('Para') })}
              </label>
            </p>
          );
        })}
        <p>
          <strong>
            {tr('Pozostałe wpisy zostaną ukryte, a ich osobne linki RSVP unieważnione.')}
          </strong>{' '}
          {tr('Liczba miejsc nie zmieni się.')}
        </p>
        {invalidPair && (
          <p role="alert">
            {tr('Do jednej pary można przypisać tylko jeden powtórzony wpis. Zmień wybór.')}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </Modal>
    </>
  );
}
