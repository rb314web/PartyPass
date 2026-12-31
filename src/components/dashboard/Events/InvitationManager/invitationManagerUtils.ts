import { tr } from '../../../../i18n/tr';
import { getAppLanguage, getIntlLocale } from '../../../../utils/locale';
import {
  Event,
  GuestInvitation,
  GuestStatus,
  InvitationDelivery,
} from '../../../../types';

import { normalizePhone } from '../../../../../functions/src/phone';
export { normalizePhone };

export type GuestFilter = 'all' | 'pending' | 'hasEmail' | 'hasPhone';
export type DeliveryMethod = InvitationDelivery['method'];
export type SendPhase = 'idle' | 'sending' | 'success' | 'error';

export const STATUS_LABELS: Record<GuestStatus, string> = {
  get pending() { return tr('Oczekuje'); },
  get accepted() { return tr('Potwierdził'); },
  get declined() { return tr('Odmówił'); },
  get maybe() { return tr('Może'); },
};

export const FILTER_OPTIONS: { id: GuestFilter; label: string }[] = [
  { id: 'all', get label() { return tr('Wszyscy'); } },
  { id: 'pending', get label() { return tr('Bez odpowiedzi'); } },
  { id: 'hasEmail', get label() { return tr('Z e-mailem'); } },
  { id: 'hasPhone', get label() { return tr('Z telefonem'); } },
];

export function matchesGuestFilter(
  invitation: GuestInvitation,
  filter: GuestFilter
): boolean {
  switch (filter) {
    case 'pending':
      return invitation.status === 'pending';
    case 'hasEmail':
      return Boolean(invitation.email?.trim());
    case 'hasPhone':
      return Boolean(normalizePhone(invitation.phone));
    default:
      return true;
  }
}

export function countByFilter(
  invitations: GuestInvitation[],
  filter: GuestFilter
): number {
  return invitations.filter(inv => matchesGuestFilter(inv, filter)).length;
}

export function formatLastSent(date?: Date): string {
  if (!date) return '';
  return date.toLocaleDateString(getIntlLocale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getDefaultSubject(kind: 'invitation' | 'reminder', title: string) {
  return kind === 'reminder'
    ? tr('Przypomnienie: {{title}}', { title })
    : tr('Zaproszenie na {{title}}', { title });
}

export function getDefaultMessage(kind: 'invitation' | 'reminder', title: string) {
  return kind === 'reminder'
    ? tr('Przypominamy o wydarzeniu „{{title}}”. Prosimy o potwierdzenie obecności.', { title })
    : '';
}

function escapeHtml(text: string) {
  return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

export function buildPrintHtml(event: Event, guests: GuestInvitation[]): string {
  const cards = guests
    .map(
      guest => `
      <section class="card">
        <header>
          <h1>${escapeHtml(event.title ?? '')}</h1>
          <p><strong>${tr('Data:')}</strong> ${event.date.toLocaleString(getIntlLocale(), {timeZone: event.timeZone || 'Europe/Warsaw', dateStyle:'long', timeStyle:'short'})}</p>
          <p><strong>${tr('Miejsce:')}</strong> ${escapeHtml(event.location ?? '')}</p>
        </header>
        <p class="guest">${tr('Dla:')} ${escapeHtml(guest.firstName ?? '')} ${escapeHtml(guest.lastName ?? '')}</p>
        ${event.description ? `<p>${escapeHtml(event.description ?? '')}</p>` : ''}
        ${event.dresscode ? `<p><strong>Dress code:</strong> ${escapeHtml(event.dresscode ?? '')}</p>` : ''}
        <div class="qr">
          <p>${tr('Potwierdź obecność — zeskanuj kod QR:')}</p>
          <img src="${escapeHtml(guest.qrCode ?? '')}" alt="QR" width="140" height="140" />
          <small>${escapeHtml(guest.rsvpUrl ?? '')}</small>
        </div>
      </section>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="${getAppLanguage()}">
<head>
  <meta charset="utf-8" />
  <title>${tr('Zaproszenia')} — ${escapeHtml(event.title ?? '')}</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 24px; color: #111; }
    .card { page-break-after: always; border: 1px solid #ddd; border-radius: 8px; padding: 24px; margin-bottom: 24px; }
    .card:last-child { page-break-after: auto; }
    header { text-align: center; margin-bottom: 16px; }
    h1 { margin: 0 0 8px; font-size: 1.4rem; }
    .guest { font-weight: 600; }
    .qr { text-align: center; margin-top: 20px; }
    .qr small { display: block; margin-top: 8px; word-break: break-all; color: #555; }
    @media print { body { margin: 0; } .card { border: none; margin: 0; } }
  </style>
</head>
<body>${cards}</body>
</html>`;
}
