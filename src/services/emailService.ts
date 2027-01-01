// Wysyłka odbywa się na serwerze. Klucz dostawcy nie trafia do przeglądarki.
async function call(data: Record<string, unknown>): Promise<void> {
  const [{ getFirebaseFunctions }, { httpsCallable }] = await Promise.all([
    import('../config/firebase'),
    import('./firebase/callable'),
  ]);
  await httpsCallable(await getFirebaseFunctions(), 'emailCommand')(data);
}

export class EmailService {
  static sendContactForm(data: {
    email: string;
    name: string;
    message: string;
    subject?: string;
    priority?: string;
    turnstileToken?: string;
  }): Promise<void> {
    return call({ action: 'contact', ...data });
  }

  /** Wysyła link potwierdzający na adres zalogowanego konta. */
  static sendVerification(language: string): Promise<void> {
    return call({ action: 'verify', language });
  }

  /** Wysyła na potwierdzony adres zalogowanego konta. */
  static sendTestEmail(): Promise<void> {
    return call({ action: 'test' });
  }
}

export default EmailService;
