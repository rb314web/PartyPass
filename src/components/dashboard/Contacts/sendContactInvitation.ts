import { NewRSVPService } from '../../../services/firebase/newRSVPService';
import type { Event, EventGuest } from '../../../types';

export async function sendContactInvitation(guest: EventGuest, event: Event) {
  const { token, rsvpUrl } = await NewRSVPService.getRSVPLinkAndQR(
    guest.id,
    event.id
  );
  const result = await NewRSVPService.sendEmailInvitations(
    [
      {
        eventGuestId: guest.id,
        firstName: guest.firstName,
        lastName: guest.lastName,
        email: guest.email,
        rsvpUrl,
        rsvpToken: token,
        status: guest.status,
      },
    ],
    event,
    { method: 'email', recipients: [guest.id], kind: 'invitation' }
  );
  if (!result.sent)
    throw new Error(result.results[0]?.error || 'Nie wysłano wiadomości.');
}
