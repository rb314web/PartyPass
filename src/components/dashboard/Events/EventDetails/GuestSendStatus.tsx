import React from 'react';
import { format } from 'date-fns';
import { Mail, MailX, MessageSquare } from 'lucide-react';
import { tr } from '../../../../i18n/tr';
import type { EventGuest } from '../../../../types';

type Sent = Pick<
  EventGuest,
  'status' | 'manualEmail' | 'smsStatus' | 'lastInvitationSentAt'
>;

/**
 * Pokazuje, czy i jak PartyPass powiadomił gościa.
 * `action` pojawia się tylko wtedy, gdy zaproszenie nie zostało jeszcze wysłane.
 */
const GuestSendStatus: React.FC<{ guest: Sent; action?: React.ReactNode }> = ({
  guest,
  action,
}) => {
  const email = guest.manualEmail ?? {};
  const sms = guest.smsStatus ?? {};
  const rows = [
    { channel: 'email', kind: 'invitation', ...email.invitation },
    { channel: 'email', kind: 'reminder', ...email.reminder },
    { channel: 'sms', kind: 'invitation', ...sms.invitation },
    { channel: 'sms', kind: 'reminder', ...sms.reminder },
  ].flatMap(({ channel, kind, status, at }) =>
    status ? [{ channel, kind, status, at: at?.toDate() }] : []
  );
  // Starsze wysyłki mają samą datę, bez rodzaju wiadomości.
  if (guest.lastInvitationSentAt && !guest.manualEmail)
    rows.unshift({
      channel: 'email',
      kind: 'invitation',
      status: 'sent',
      at: guest.lastInvitationSentAt,
    });

  if (!rows.length) {
    if (guest.status && guest.status !== 'pending') return null;
    return (
      <div className="event-details__guest-sent">
        <MailX size={14} aria-hidden="true" />
        <span>{tr('Nie wysłano jeszcze zaproszenia')}</span>
        {action}
      </div>
    );
  }
  return (
    <>
      {rows.map(({ channel, kind, status, at }) => {
        const Icon = channel === 'sms' ? MessageSquare : Mail;
        const text =
          status === 'pending'
            ? tr('wysyłka trwa lub wynik jest nieznany')
            : kind === 'reminder'
              ? status === 'sent'
                ? tr('przypomnienie wysłane')
                : tr('nie udało się wysłać przypomnienia')
              : status === 'sent'
                ? tr('zaproszenie wysłane')
                : tr('nie udało się wysłać zaproszenia');
        return (
          <div
            key={channel + kind}
            className={`event-details__guest-sent event-details__guest-sent--${status}`}
          >
            <Icon size={14} aria-hidden="true" />
            <span>
              {channel === 'sms' ? 'SMS' : 'E-mail'}: {text}
              {at && ` · ${format(at, 'dd.MM.yyyy HH:mm')}`}
            </span>
            {channel === 'email' &&
              kind === 'invitation' &&
              status === 'failed' &&
              action}
          </div>
        );
      })}
    </>
  );
};

export default GuestSendStatus;
