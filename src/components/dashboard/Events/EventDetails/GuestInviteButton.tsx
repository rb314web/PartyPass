import React, { useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { tr } from '../../../../i18n/tr';
import { InvitationService } from '../../../../services/firebase/invitationService';
import { NewRSVPService } from '../../../../services/firebase/newRSVPService';
import type { Contact, Event, EventGuest } from '../../../../types';
import { getDefaultSubject } from '../InvitationManager/invitationManagerUtils';
import type { ToastType } from '../../../common/Toast/Toast';

interface Props {
  event: Event;
  guest: EventGuest & { contact: Contact };
  onResult: (message: string, type: ToastType) => void;
}

/** Wysyła zaproszenie e-mail jednemu gościowi prosto z listy. */
const GuestInviteButton: React.FC<Props> = ({ event, guest, onResult }) => {
  const busy = useRef(false);
  const [sending, setSending] = useState(false);
  const email = guest.contact.email.trim();
  const again = guest.manualEmail?.invitation?.status === 'failed';

  const send = async () => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      const { rsvpUrl, token } = await NewRSVPService.getRSVPLinkAndQR(
        guest.id,
        event.id
      );
      const { results } = await InvitationService.sendEmailInvitations(
        [
          {
            eventGuestId: guest.id,
            contactId: guest.contactId,
            email,
            firstName: guest.contact.firstName,
            lastName: guest.contact.lastName,
            status: guest.status,
            rsvpToken: token,
            rsvpUrl,
            manualEmail: guest.manualEmail,
          },
        ],
        event,
        {
          method: 'email',
          kind: 'invitation',
          recipients: [email],
          subject: getDefaultSubject('invitation', event.title),
          includeQR: true,
        }
      );
      if (results[0]?.status === 'sent')
        onResult(tr('Zaproszenie wysłane na {{email}}.', { email }), 'success');
      else
        onResult(
          results[0]?.error || tr('Nie udało się wysłać zaproszenia.'),
          'error'
        );
    } catch (error) {
      onResult(
        error instanceof Error
          ? error.message
          : tr('Nie udało się wysłać zaproszenia.'),
        'error'
      );
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  return (
    <button
      type="button"
      className="event-details__guest-invite"
      onClick={send}
      disabled={sending}
      aria-busy={sending}
      title={tr('Wyślij zaproszenie na {{email}}', { email })}
    >
      {sending ? (
        <Loader2
          size={14}
          className="event-details__guest-status-spinner"
          aria-hidden="true"
        />
      ) : (
        <Send size={14} aria-hidden="true" />
      )}
      {sending
        ? tr('Wysyłanie…')
        : again
          ? tr('Wyślij ponownie')
          : tr('Wyślij zaproszenie')}
    </button>
  );
};

export default GuestInviteButton;
