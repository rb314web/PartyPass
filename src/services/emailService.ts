import { tr } from '../i18n/tr';
// services/emailService.ts
import type { Event } from '../types';
type EmailJsClient = typeof import('@emailjs/browser').default;

let emailJsClient: EmailJsClient | null = null;
let emailJsLoadPromise: Promise<EmailJsClient> | null = null;

export class EmailService {
  private static readonly SERVICE_ID =
    process.env.REACT_APP_EMAILJS_SERVICE_ID || '';
  private static readonly TEMPLATE_ID =
    process.env.REACT_APP_EMAILJS_TEMPLATE_ID || '';
  private static readonly CONTACT_TEMPLATE_ID =
    process.env.REACT_APP_EMAILJS_CONTACT_TEMPLATE_ID ||
    process.env.REACT_APP_EMAILJS_TEMPLATE_ID ||
    '';
  private static readonly RSVP_NOTIFICATION_TEMPLATE_ID =
    process.env.REACT_APP_EMAILJS_RSVP_TEMPLATE_ID ||
    process.env.REACT_APP_EMAILJS_TEMPLATE_ID ||
    '';
  private static readonly REMINDER_ORGANIZER_TEMPLATE_ID =
    process.env.REACT_APP_EMAILJS_REMINDER_ORG_TEMPLATE_ID ||
    process.env.REACT_APP_EMAILJS_TEMPLATE_ID ||
    '';
  private static readonly REMINDER_GUEST_TEMPLATE_ID =
    process.env.REACT_APP_EMAILJS_REMINDER_GUEST_TEMPLATE_ID ||
    process.env.REACT_APP_EMAILJS_TEMPLATE_ID ||
    '';
  private static readonly PUBLIC_KEY =
    process.env.REACT_APP_EMAILJS_PUBLIC_KEY || '';

  private static async getEmailJs(): Promise<EmailJsClient> {
    if (emailJsClient) {
      return emailJsClient;
    }

    if (!emailJsLoadPromise) {
      emailJsLoadPromise = import('@emailjs/browser').then(module => {
        emailJsClient = module.default;
        if (this.PUBLIC_KEY) {
          emailJsClient.init(this.PUBLIC_KEY);
        }
        return emailJsClient;
      });
    }

    return emailJsLoadPromise;
  }

  /** Opcjonalne preload — nie blokuje startu aplikacji. */
  static init(): void {
    if (this.PUBLIC_KEY) {
      void this.getEmailJs();
    }
  }

  /**
   * Wysyła wiadomość z formularza kontaktowego
   * Używa EmailJS bezpośrednio z przeglądarki
   */
  static async sendContactForm(data: {
    email: string;
    name: string;
    message: string;
    subject?: string;
    priority?: string;
    turnstileToken?: string;
  }): Promise<void> {
    try {
      if (!this.SERVICE_ID || !this.CONTACT_TEMPLATE_ID || !this.PUBLIC_KEY) {
        throw new Error(
          'Formularz kontaktowy nie jest skonfigurowany. Ustaw REACT_APP_EMAILJS_SERVICE_ID, REACT_APP_EMAILJS_CONTACT_TEMPLATE_ID i REACT_APP_EMAILJS_PUBLIC_KEY w .env.local'
        );
      }

      const priorityLabel =
        data.priority === 'high'
          ? 'Wysoki'
          : data.priority === 'low'
            ? 'Niski'
            : 'Średni';

      const subjectLine =
        data.subject?.trim() || 'Nowa wiadomość z formularza kontaktowego';

      const fullMessage = [
        data.subject?.trim() ? `Temat: ${data.subject.trim()}` : '',
        data.priority ? `Priorytet: ${priorityLabel}` : '',
        '',
        data.message.trim(),
      ]
        .filter(
          (line, index, arr) =>
            line !== '' || (index > 0 && arr[index - 1] !== '')
        )
        .join('\n');

      const templateParams = {
        to_name: 'Administrator PartyPass',
        from_name: data.name,
        name: data.name,
        from_email: data.email,
        email: data.email,
        reply_to: data.email,
        subject: subjectLine,
        message: fullMessage,
        priority: priorityLabel,
        turnstile_token: data.turnstileToken || '',
        time: new Date().toLocaleString('pl-PL', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      };

      const emailjs = await this.getEmailJs();
      await emailjs.send(
        this.SERVICE_ID,
        this.CONTACT_TEMPLATE_ID,
        templateParams,
        this.PUBLIC_KEY
      );
    } catch (error: unknown) {
      console.error('❌ Błąd podczas wysyłania wiadomości:', error);

      const err = error as { text?: string; message?: string };
      const errorMessage =
        err.text ||
        err.message ||
        tr('Nie udało się wysłać wiadomości. Spróbuj ponownie później.');
      throw new Error(errorMessage);
    }
  }

  /**
   * Loguje wiadomość z formularza kontaktowego do konsoli (fallback)
   */
  private static logContactFormToConsole(data: {
    email: string;
    name: string;
    message: string;
  }): void {
    console.log('📧 WIADOMOŚĆ KONTAKTOWA (Fallback):');
    console.log('━'.repeat(50));
    console.log(`Od: ${data.name} <${data.email}>`);
    console.log('Temat: Nowa wiadomość z formularza kontaktowego');
    console.log('━'.repeat(50));
    console.log(data.message);
    console.log('━'.repeat(50));
  }

  /**
   * Wysyła powiadomienie o odpowiedzi RSVP do organizatora
   */
  static async sendRSVPNotification(
    organizerEmail: string,
    organizerName: string,
    guestData: {
      name: string;
      email: string;
      response: 'accepted' | 'declined' | 'maybe';
      plusOne?: string;
      dietary?: string;
      notes?: string;
    },
    event: Event,
    stats: {
      accepted: number;
      pending: number;
      declined: number;
      total: number;
    }
  ): Promise<void> {
    try {
      if (
        !this.SERVICE_ID ||
        !this.RSVP_NOTIFICATION_TEMPLATE_ID ||
        !this.PUBLIC_KEY
      ) {
        console.warn('RSVP notification template not configured');
        this.logRSVPNotificationToConsole(
          organizerEmail,
          organizerName,
          guestData,
          event,
          stats
        );
        return;
      }

      const responseText = {
        accepted: 'potwierdził',
        declined: 'odrzucił',
        maybe: 'jest niezdecydowany na',
      }[guestData.response];

      const statusBadge = {
        accepted: '✅ Potwierdził',
        declined: '❌ Odrzucił',
        maybe: '❓ Niezdecydowany',
      }[guestData.response];

      const responseStatus = guestData.response;

      const templateParams = {
        to_email: organizerEmail,
        organizer_name: organizerName,
        guest_name: guestData.name,
        guest_email: guestData.email,
        event_title: event.title,
        event_date: new Date(event.date).toLocaleDateString('pl-PL', {
          timeZone: event.timeZone || 'Europe/Warsaw',
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        event_url: `${window.location.origin}/dashboard/events/${event.id}`,
        response_text: responseText,
        status_badge: statusBadge,
        response_status: responseStatus,
        plusOne: guestData.plusOne || '',
        dietary_restrictions: guestData.dietary || '',
        notes: guestData.notes || '',
        accepted_count: stats.accepted,
        pending_count: stats.pending,
        declined_count: stats.declined,
        total_guests: stats.total,
      };

      const emailjs = await this.getEmailJs();
      await emailjs.send(
        this.SERVICE_ID,
        this.RSVP_NOTIFICATION_TEMPLATE_ID,
        templateParams,
        this.PUBLIC_KEY
      );

      console.log(`✅ RSVP notification sent to ${organizerEmail}`);
    } catch (error) {
      console.error(
        `❌ Error sending RSVP notification to ${organizerEmail}:`,
        error
      );
      // Don't throw - notification failure shouldn't break RSVP processing
    }
  }

  /**
   * Wysyła przypomnienie o wydarzeniu
   */
  static async sendEventReminder(
    recipient: {
      email: string;
      name: string;
      isOrganizer: boolean;
    },
    event: Event,
    daysUntil: number,
    organizerStats?: {
      accepted: number;
      pending: number;
      declined: number;
      total: number;
    }
  ): Promise<void> {
    try {
      const templateId = recipient.isOrganizer
        ? this.REMINDER_ORGANIZER_TEMPLATE_ID
        : this.REMINDER_GUEST_TEMPLATE_ID;

      if (!this.SERVICE_ID || !templateId || !this.PUBLIC_KEY) {
        console.warn('Event reminder template not configured');
        return;
      }

      const timeDescription =
        daysUntil === 0
          ? 'dzisiaj'
          : daysUntil === 1
            ? 'jutro'
            : `za ${daysUntil} dni`;

      const templateParams: any = {
        to_email: recipient.email,
        recipient_name: recipient.name,
        event_title: event.title,
        event_date: new Date(event.date).toLocaleDateString('pl-PL', {
          timeZone: event.timeZone || 'Europe/Warsaw',
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        event_location: event.location || 'Brak lokalizacji',
        event_description: event.description || '',
        dresscode: event.dresscode || '',
        additional_info: event.additionalInfo || '',
        time_description: timeDescription,
        days_until: daysUntil,
        event_url: `${window.location.origin}/dashboard/events/${event.id}`,
      };

      // Dodaj statystyki tylko dla organizatora
      if (recipient.isOrganizer && organizerStats) {
        templateParams.accepted_count = organizerStats.accepted;
        templateParams.pending_count = organizerStats.pending;
        templateParams.declined_count = organizerStats.declined;
        templateParams.total_guests = organizerStats.total;
      }

      const emailjs = await this.getEmailJs();
      await emailjs.send(
        this.SERVICE_ID,
        templateId,
        templateParams,
        this.PUBLIC_KEY
      );

      console.log(`✅ Event reminder sent to ${recipient.email}`);
    } catch (error) {
      console.error(
        `❌ Error sending event reminder to ${recipient.email}:`,
        error
      );
    }
  }

  /**
   * Loguje powiadomienie RSVP do konsoli (fallback)
   */
  private static logRSVPNotificationToConsole(
    organizerEmail: string,
    organizerName: string,
    guestData: any,
    event: Event,
    stats: any
  ): void {
    console.log('📧 RSVP NOTIFICATION (Fallback):');
    console.log('━'.repeat(50));
    console.log(`TO: ${organizerEmail}`);
    console.log(`ORGANIZER: ${organizerName}`);
    console.log(`GUEST: ${guestData.name} (${guestData.email})`);
    console.log(`RESPONSE: ${guestData.response}`);
    console.log(`EVENT: ${event.title}`);
    console.log(`STATS: ${stats.accepted}/${stats.total} confirmed`);
    console.log('━'.repeat(50));
  }

  /**
   * Sprawdza czy EmailJS jest skonfigurowany
   */
  static isConfigured(): boolean {
    return !!(this.SERVICE_ID && this.TEMPLATE_ID && this.PUBLIC_KEY);
  }

  /**
   * Zwraca status konfiguracji
   */
  static getConfigurationStatus(): {
    configured: boolean;
    missing: string[];
    message: string;
  } {
    const missing: string[] = [];

    if (!this.SERVICE_ID) missing.push('REACT_APP_EMAILJS_SERVICE_ID');
    if (!this.TEMPLATE_ID) missing.push('REACT_APP_EMAILJS_TEMPLATE_ID');
    if (!this.PUBLIC_KEY) missing.push('REACT_APP_EMAILJS_PUBLIC_KEY');

    const configured = missing.length === 0;

    return {
      configured,
      missing,
      message: configured
        ? 'EmailJS jest poprawnie skonfigurowany'
        : `Brakuje zmiennych środowiskowych: ${missing.join(', ')}`,
    };
  }
}

export default EmailService;
