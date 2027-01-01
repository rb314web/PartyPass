import { getAppBaseUrl } from './mailer';

export function escapeHtml(value: unknown) {
  return String(value ?? '').replace(
    /[&<>"'{}]/g,
    char => '&#' + char.charCodeAt(0) + ';'
  );
}

const lines = (value: string) => escapeHtml(value).replace(/\r?\n/g, '<br>');

type Row = [label: string, value: string | undefined];

function layout(content: {
  title: string;
  greeting?: string;
  message: string;
  rows?: Row[];
  button?: { label: string; url: string };
  note?: string;
  footer: string;
  english?: boolean;
}) {
  const rows = (content.rows || []).filter(
    (row): row is [string, string] => !!row[1]?.trim()
  );
  const privacy =
    getAppBaseUrl() + '/privacy' + (content.english ? '?lang=en' : '');
  const privacyLabel = content.english ? 'Privacy policy' : 'Polityka prywatności';
  const fallback = content.english
    ? 'If the button does not work, open this address:'
    : 'Jeśli przycisk nie działa, otwórz ten adres:';
  const html = `<!doctype html>
<html lang="${content.english ? 'en' : 'pl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(content.title)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f4f4f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px">
<tr><td style="padding:28px 28px 0;font-size:14px;font-weight:bold;color:#6d28d9">PartyPass</td></tr>
<tr><td style="padding:12px 28px 28px;font-size:16px;line-height:1.5">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#111827">${escapeHtml(content.title)}</h1>
${content.greeting ? `<p style="margin:0 0 12px">${escapeHtml(content.greeting)}</p>` : ''}
<p style="margin:0 0 20px">${lines(content.message)}</p>
${
  rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:15px">${rows
        .map(
          ([label, value]) =>
            `<tr><td valign="top" style="padding:6px 12px 6px 0;color:#6b7280;width:110px">${escapeHtml(label)}</td><td valign="top" style="padding:6px 0">${lines(value)}</td></tr>`
        )
        .join('')}</table>`
    : ''
}
${
  content.button
    ? `<p style="margin:0 0 20px"><a href="${escapeHtml(content.button.url)}" style="display:inline-block;padding:13px 24px;background:#6d28d9;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold">${escapeHtml(content.button.label)}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#6b7280">${fallback}<br><a href="${escapeHtml(content.button.url)}" style="color:#6d28d9;word-break:break-all">${escapeHtml(content.button.url)}</a></p>`
    : ''
}
${content.note ? `<p style="margin:0;font-size:14px">${lines(content.note)}</p>` : ''}
</td></tr></table>
<p style="max-width:560px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#6b7280">${lines(content.footer)}<br><a href="${escapeHtml(privacy)}" style="color:#6b7280">${privacyLabel}</a></p>
</td></tr></table></body></html>`;
  const text = [
    content.title,
    content.greeting,
    content.message,
    rows.map(([label, value]) => `${label}: ${value}`).join('\n'),
    content.button && `${content.button.label}: ${content.button.url}`,
    content.note,
    '--\n' + content.footer + '\n' + privacyLabel + ': ' + privacy,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { html, text };
}

export function invitationMail(data: {
  name: string;
  message: string;
  event: {
    title: string;
    location: string;
    description?: string;
    dresscode?: string;
    additionalInfo?: string;
  };
  date: string;
  url: string;
  qr: boolean;
}) {
  return layout({
    title: data.event.title,
    greeting: data.name ? `Cześć ${data.name},` : 'Cześć,',
    message: data.message,
    rows: [
      ['Kiedy', data.date],
      ['Gdzie', data.event.location],
      ['Opis', data.event.description],
      ['Strój', data.event.dresscode],
      ['Informacje', data.event.additionalInfo],
    ],
    button: { label: 'Odpowiedz na zaproszenie', url: data.url },
    note: data.qr
      ? 'W załączniku jest kod QR z Twoim zaproszeniem. Możesz pokazać go przy wejściu.'
      : undefined,
    footer:
      'Dostajesz tę wiadomość, bo organizator wydarzenia podał Twój adres w PartyPass. Link jest przeznaczony dla Ciebie, nie przekazuj go dalej. Nie odpowiadaj na tego e-maila. W sprawie wydarzenia skontaktuj się z organizatorem.',
  });
}

export function rsvpNoticeMail(data: {
  organizer: string;
  guest: string;
  message: string;
  rows: Row[];
  url: string;
}) {
  return layout({
    title: 'Nowa odpowiedź na zaproszenie',
    greeting: `Cześć ${data.organizer},`,
    message: data.message,
    rows: data.rows,
    button: { label: 'Zobacz wydarzenie', url: data.url },
    footer:
      'Powiadomienia o odpowiedziach gości wyłączysz w ustawieniach PartyPass.',
  });
}

export function contactMail(data: {
  name: string;
  email: string;
  subject: string;
  priority: string;
  message: string;
  account: string;
}) {
  return layout({
    title: data.subject || 'Wiadomość z formularza kontaktowego',
    message: data.message,
    rows: [
      ['Od', data.name],
      ['E-mail', data.email],
      ['Priorytet', data.priority],
      ['Konto', data.account],
    ],
    footer:
      'Wiadomość z formularza kontaktowego PartyPass. Odpowiedź trafi na adres podany przez nadawcę.',
  });
}

export function testMail() {
  return layout({
    title: 'Test powiadomień PartyPass',
    message:
      'Wszystko działa. Na ten adres będą przychodzić powiadomienia o odpowiedziach gości.',
    footer: 'Wysłano na prośbę z ustawień Twojego konta PartyPass.',
  });
}

export function verificationMail(url: string, english: boolean) {
  return english
    ? {
        subject: 'Confirm your email address in PartyPass',
        ...layout({
          english,
          title: 'Confirm your email address',
          message:
            'Thanks for creating a PartyPass account. Confirm your address to send invitations to your guests.',
          button: { label: 'Confirm address', url },
          footer:
            'You are receiving this message because this address was used to create a PartyPass account. If it was not you, ignore this email.',
        }),
      }
    : {
        subject: 'Potwierdź adres e-mail w PartyPass',
        ...layout({
          title: 'Potwierdź adres e-mail',
          message:
            'Dziękujemy za założenie konta w PartyPass. Potwierdź adres, aby wysyłać zaproszenia do gości.',
          button: { label: 'Potwierdź adres', url },
          footer:
            'Dostajesz tę wiadomość, bo na ten adres założono konto w PartyPass. Jeśli to nie Ty, zignoruj tego e-maila.',
        }),
      };
}
