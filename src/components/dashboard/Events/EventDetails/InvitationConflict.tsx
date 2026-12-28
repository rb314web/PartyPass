import React, { useState } from 'react';
import { EventGuest } from '../../../../types';
import { eventCommand } from '../../../../services/firebase/eventCommand';
import { getPartyDisplayLabel } from '../../../../utils/partyInvitationUtils';
import Modal from '../../../common/Modal/Modal';

export default function InvitationConflict({
  guests,
  refresh,
}: {
  guests: EventGuest[];
  refresh: () => Promise<void>;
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
  const save = async () => {
    if (busy || selected.length !== seats) return;
    setBusy(true);
    try {
      await eventCommand('resolveGuestConflict', {
        eventId: candidates[0].eventId,
        matches,
        keep: selected,
      });
      setOpen(false);
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Nie udało się zapisać wyboru.'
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
        Część wpisów może powtarzać osoby towarzyszące. Ich linki RSVP czekają
        na weryfikację.{' '}
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={() => {
            setOpen(true);
            setError('');
            setSelected([]);
          }}
        >
          Sprawdź zaproszenia
        </button>
      </p>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        closeDisabled={busy}
        title="Które wpisy są osobnymi zaproszeniami?"
        footer={
          <>
            <button
              type="button"
              className="pp-btn pp-btn--outline"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Anuluj
            </button>
            <button
              type="button"
              className="pp-btn pp-btn--primary"
              disabled={busy || selected.length !== seats}
              onClick={save}
            >
              Zatwierdź wybór
            </button>
          </>
        }
      >
        <p>
          Zaznacz osobne zaproszenia. Wybrano {selected.length} z {seats}.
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
                {g.invitedAt.toLocaleString('pl-PL')}
                <br />
                Możliwe powtórzenie w zaproszeniu „
                {main ? getPartyDisplayLabel(main) : 'Para'}”
              </label>
            </p>
          );
        })}
        <p>
          <strong>
            Pozostałe wpisy zostaną ukryte, a ich osobne linki RSVP
            unieważnione.
          </strong>{' '}
          Liczba miejsc nie zmieni się.
        </p>
        {error && <p role="alert">{error}</p>}
      </Modal>
    </>
  );
}
