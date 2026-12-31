import axios from 'axios';

export interface EmailJsConfig {
  serviceId: string;
  templateId: string;
  publicKey: string;
}

export function getEmailJsConfig(
  templateKey:
    | 'template_id'
    | 'invitation_template_id'
    | 'rsvp_notification_template_id' = 'template_id'
): EmailJsConfig | null {
  const serviceId = process.env.EMAILJS_SERVICE_ID;
  const publicKey = process.env.EMAILJS_PUBLIC_KEY;
  const templateId =
    process.env['EMAILJS_' + templateKey.toUpperCase()] ||
    process.env.EMAILJS_TEMPLATE_ID;

  if (!serviceId || !templateId || !publicKey) {
    return null;
  }

  return { serviceId, templateId, publicKey };
}

export async function sendEmailJs(
  emailjsConfig: EmailJsConfig,
  templateParams: Record<string, string | number>
): Promise<void> {
  const response = await axios.post(
    'https://api.emailjs.com/api/v1.0/email/send',
    {
      service_id: emailjsConfig.serviceId,
      template_id: emailjsConfig.templateId,
      user_id: emailjsConfig.publicKey,
      template_params: templateParams,
    },
    // Gość czeka na zapis RSVP, więc dostawca nie może go wstrzymywać.
    { timeout: 10000, headers: { 'Content-Type': 'application/json' } }
  );

  if (response.status !== 200) {
    throw new Error(`EmailJS zwrócił status ${response.status}`);
  }
}

export function getAppBaseUrl(): string {
  return (process.env.APP_BASE_URL || 'http://localhost:3000').replace(
    /\/$/,
    ''
  );
}
