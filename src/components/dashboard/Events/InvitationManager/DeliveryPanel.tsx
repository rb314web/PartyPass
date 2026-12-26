import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../../../../config/firebase';
import { useAuth } from '../../../../hooks/useAuth';
import {
  RefreshCw,
  Loader2,
  Mail,
  Printer,
  Send,
  Smartphone,
} from 'lucide-react';
import {
  GuestInvitation,
  InvitationSendResult,
  InvitationSendResultItem,
} from '../../../../types';
import { DeliveryMethod, SendPhase } from './invitationManagerUtils';

interface DeliveryPanelProps {
  method: DeliveryMethod;
  onMethodChange: (method: DeliveryMethod) => void;
  subject: string;
  onSubjectChange: (value: string) => void;
  message: string;
  onMessageChange: (value: string) => void;
  includeQr: boolean;
  onIncludeQrChange: (value: boolean) => void;
  phase: SendPhase;
  sendResult: InvitationSendResult | null;
  sendError: string | null;
  issues: { guest: GuestInvitation; item: InvitationSendResultItem }[];
  retryCount: number;
  onRetry: () => void;
  canSend: boolean;
  isReminder: boolean;
  selectedCount: number;
  emailCount: number;
  phoneCount: number;
  onSend: () => void;
}

const METHODS: {
  id: DeliveryMethod;
  label: string;
  icon: React.ReactNode;
}[] = [
  { id: 'email', label: 'E-mail', icon: <Mail size={16} /> },
  { id: 'sms', label: 'SMS', icon: <Smartphone size={16} /> },
  { id: 'print', label: 'Druk', icon: <Printer size={16} /> },
];

const DeliveryPanel: React.FC<DeliveryPanelProps> = ({
  method,
  onMethodChange,
  subject,
  onSubjectChange,
  message,
  onMessageChange,
  includeQr,
  onIncludeQrChange,
  phase,
  sendResult,
  sendError,
  issues,
  retryCount,
  onRetry,
  canSend,
  isReminder,
  selectedCount,
  emailCount,
  phoneCount,
  onSend,
}) => {
  const { user } = useAuth();
  const sms = useQuery({
    queryKey: ['smsAvailability', user?.id],
    enabled: !!user?.id,
    retry: false,
    queryFn: async () => {
      const check = httpsCallable<void, { enabled: boolean }>(
        await getFirebaseFunctions(), 'smsAvailability'
      );
      return (await check()).data.enabled;
    },
  });
  const summary =
    method === 'email'
      ? `${emailCount} z ${selectedCount} ma e-mail`
      : method === 'sms'
        ? `${phoneCount} z ${selectedCount} ma telefon`
        : `${selectedCount} do wydruku`;

  const smsUnavailable = method === 'sms' && !sms.data;
  const sendLabel =
    phase === 'sending'
      ? 'Wysyłanie…'
      : method === 'print'
        ? 'Drukuj'
        : isReminder
          ? 'Wyślij przypomnienia'
          : 'Wyślij zaproszenia';

  return (
    <aside className="inv-modal__panel inv-modal__panel--delivery">
      <h3 className="inv-modal__aside-title">Wysyłka</h3>

      <div
        className="inv-modal__methods"
        role="radiogroup"
        aria-label="Metoda wysyłki"
      >
        {METHODS.map(item => (
          <button
            key={item.id}
            type="button"
            role="radio"
            disabled={phase === 'sending' || (item.id === 'sms' && !sms.data)}
            aria-checked={method === item.id}
            className={`inv-modal__method${method === item.id ? ' is-active' : ''}`}
            onClick={() => onMethodChange(item.id)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      {!sms.data && (
        <p role="status" className="inv-modal__hint">
          {sms.isPending ? 'Sprawdzanie dostępności SMS…' : sms.isError ? (
            <>Nie udało się sprawdzić dostępności SMS. <button type="button" onClick={() => void sms.refetch()}>Spróbuj ponownie</button></>
          ) : 'Wysyłka SMS wymaga osobnej aktywacji na koncie.'}
        </p>
      )}

      {method === 'email' && (
        <p className="inv-modal__hint">
          Serwer PartyPass może wysłać do 100 e-maili naraz.
        </p>
      )}

      {method === 'email' && (
        <div className="inv-modal__form">
          <label className="inv-modal__field">
            <span>Temat</span>
            <input
              type="text"
              disabled={phase === 'sending'}
              value={subject}
              onChange={e => onSubjectChange(e.target.value)}
            />
          </label>
          <label className="inv-modal__field">
            <span>Treść (opcjonalnie)</span>
            <textarea
              rows={3}
              disabled={phase === 'sending'}
              value={message}
              onChange={e => onMessageChange(e.target.value)}
              placeholder="Wiadomość dla gości…"
            />
          </label>
          <label className="inv-modal__toggle">
            <input
              type="checkbox"
              disabled={phase === 'sending'}
              checked={includeQr}
              onChange={e => onIncludeQrChange(e.target.checked)}
            />
            Dołącz kod QR w e-mailu
          </label>
        </div>
      )}

      {method === 'sms' && (
        <p className="inv-modal__hint">
          Twilio wyśle płatny SMS z osobistym linkiem RSVP. Wybierz maksymalnie
          50 gości. Limit konta to 100 prób dziennie. Pomijamy brak numeru i
          ponowne próby tego samego rodzaju dla gościa w tym samym dniu UTC.
        </p>
      )}

      {method === 'print' && (
        <p className="inv-modal__hint">
          Wygeneruje dokument z kodami QR do wydruku dla zaznaczonych gości.
        </p>
      )}

      {sendError && (
        <div
          className="inv-modal__feedback inv-modal__feedback--error"
          role="alert"
        >
          <p>{sendError}</p>
          <p>
            Brak wyników dla poszczególnych osób. Przed kolejną próbą sprawdź
            historię wysyłek.
          </p>
        </div>
      )}

      {sendResult && (
        <div className="inv-modal__feedback" role="status">
          <p>
            {method === 'sms' ? 'Przyjęte przez Twilio' : 'Wysłano'}{' '}
            {sendResult.sent}
            {sendResult.failed > 0 && ` · błędy ${sendResult.failed}`}
            {sendResult.skipped > 0 && ` · pominięto ${sendResult.skipped}`}
          </p>
          {issues.length > 0 && (
            <ul className="inv-modal__issues">
              {issues.map(({ guest, item }) => (
                <li key={item.eventGuestId}>
                  <strong>
                    {guest.firstName} {guest.lastName}
                  </strong>
                  <span>{method === 'sms' ? guest.phone : guest.email}</span>
                  <span
                    className={
                      item.status === 'failed'
                        ? 'inv-modal__failure'
                        : undefined
                    }
                  >
                    {item.status === 'failed' ? 'Błąd wysyłki' : 'Pominięto'}
                    {item.error && ` · ${item.error}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {retryCount > 0 && (
            <button
              type="button"
              className="inv-modal__retry"
              onClick={onRetry}
              disabled={phase === 'sending' || smsUnavailable}
            >
              <RefreshCw size={16} aria-hidden /> Ponów tylko nieudane (
              {retryCount})
            </button>
          )}
        </div>
      )}

      <div className="inv-modal__aside-foot">
        <p className="inv-modal__summary">
          {!selectedCount && (sendResult || sendError)
            ? 'Zaznacz gości, aby rozpocząć nową wysyłkę.'
            : summary}
        </p>
        {(selectedCount > 0 || phase === 'sending') && (
          <button
            type="button"
            className={`inv-modal__submit inv-modal__submit--${phase === 'sending' ? 'sending' : 'idle'}`}
            disabled={!canSend || smsUnavailable}
            onClick={onSend}
          >
            {phase === 'sending' && (
              <Loader2 size={18} className="inv-modal__spin" />
            )}
            {phase !== 'sending' && <Send size={18} />}
            {sendLabel}
          </button>
        )}
      </div>
    </aside>
  );
};

export default DeliveryPanel;
