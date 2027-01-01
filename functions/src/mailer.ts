import axios from 'axios';
import * as functions from 'firebase-functions';
import * as admin from 'firebase-admin';

// Funkcje wysyłające e-maile muszą mieć ten sekret w runWith({ secrets }).
export const MAIL_SECRET = 'BREVO_API_KEY';

export interface Mail {
  to: string;
  name?: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: { email: string; name?: string };
  attachment?: { name: string; content: string }[];
}

export function mailConfigured() {
  return !!process.env.BREVO_API_KEY?.trim();
}

export function getAppBaseUrl(): string {
  return (process.env.APP_BASE_URL || 'http://localhost:3000').replace(
    /\/$/,
    ''
  );
}

// Brevo wykonuje znaczniki {{ }} i {% %} także w przesłanej treści, a tytuły
// i wiadomości wpisują użytkownicy. W HTML klamry zamienia escapeHtml.
function plain(value: string) {
  return value.replace(/\{(?=[{%#])/g, '{ ');
}

function oneLine(value: string, max: number) {
  return plain(value.replace(/\s+/g, ' ').trim()).slice(0, max);
}

// Zastępuje błąd axios, który zawiera klucz API i adres odbiorcy.
export class MailError extends Error {
  constructor(readonly status?: number, readonly code?: string) {
    super('Brevo nie potwierdziło przyjęcia wiadomości');
  }
}

export async function sendMail(mail: Mail): Promise<void> {
  const name = mail.name && oneLine(mail.name, 70);
  const replyName = mail.replyTo?.name && oneLine(mail.replyTo.name, 70);
  try {
    await axios.post(
      'https://api.brevo.com/v3/smtp/email',
      {
        sender: {
          name: 'PartyPass',
          email: process.env.EMAIL_FROM || 'zaproszenia@partypass.pl',
        },
        to: [{ email: mail.to, ...(name ? { name } : {}) }],
        subject: oneLine(mail.subject, 200),
        htmlContent: mail.html,
        textContent: plain(mail.text),
        ...(mail.replyTo
          ? {
              replyTo: {
                email: mail.replyTo.email,
                ...(replyName ? { name: replyName } : {}),
              },
            }
          : {}),
        ...(mail.attachment ? { attachment: mail.attachment } : {}),
      },
      {
        // Gość czeka na zapis RSVP, więc dostawca nie może go wstrzymywać.
        timeout: 10000,
        headers: {
          'Content-Type': 'application/json',
          'api-key': (process.env.BREVO_API_KEY || '').trim(),
        },
      }
    );
  } catch (error) {
    const response = axios.isAxiosError(error) ? error.response : undefined;
    const failure = new MailError(response?.status, response?.data?.code);
    functions.logger.error(failure.message, {
      status: failure.status ?? 'brak odpowiedzi',
      code: failure.code ?? null,
      message: String(response?.data?.message ?? '')
        .replace(/[^\s@]+@[^\s@]+/g, '[adres]')
        .slice(0, 300),
    });
    throw failure;
  }
}

export function isEmailRejection(error: unknown) {
  const status = error instanceof MailError ? error.status : undefined;
  return !!status && status >= 400 && status < 500 && status !== 408;
}

export function rejectionText(error: unknown) {
  const { status, code } = error instanceof MailError ? error : new MailError();
  if (status === 402 || status === 429 || code === 'not_enough_credits')
    return SERVICE_LIMIT;
  if (status === 401 || status === 403)
    return 'Wysyłka e-maili jest chwilowo niedostępna. Napisz do obsługi PartyPass.';
  return 'Dostawca poczty odrzucił wiadomość. Sprawdź adres e-mail.';
}

export const SERVICE_LIMIT =
  'Wyczerpano dzienny limit e-maili całego serwisu. Spróbuj ponownie jutro.';

type Snapshot = FirebaseFirestore.DocumentSnapshot;

// Jeden dokument na cały serwis. Chroni pakiet Brevo (300 wiadomości dziennie).
export function serviceQuota() {
  return admin.firestore().collection('emailUsage').doc('service');
}

// Zwraca nowy stan licznika albo null, gdy limit serwisu jest wyczerpany.
export function nextServiceUsage(snapshot: Snapshot) {
  const day = new Date().toISOString().slice(0, 10);
  const data = snapshot.data();
  const count = data?.day === day ? data.count || 0 : 0;
  const limit = Number(process.env.EMAIL_DAILY_LIMIT) || 300;
  return count >= limit ? null : { day, count: count + 1 };
}
