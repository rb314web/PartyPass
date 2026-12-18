import { safeStorage } from '../utils/safeStorage';
export const COOKIE_CONSENT_KEY = 'partypass-cookie-consent';
export const COOKIE_CONSENT_EVENT = 'partypass:cookie-consent';

export type CookieConsentChoice = 'accepted' | 'rejected';

/**
 * Wybór z bieżącej sesji — używany, gdy nie da się go zapisać w localStorage
 * (zablokowane dane witryn). Bez tego po akceptacji analityka i tak by się nie
 * włączyła, bo odczyt ze storage zwracałby null.
 */
let sessionChoice: CookieConsentChoice | null = null;

export function getCookieConsent(): CookieConsentChoice | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const stored = safeStorage.getItem(COOKIE_CONSENT_KEY);
  if (stored === 'accepted' || stored === 'rejected') {
    return stored;
  }

  return sessionChoice;
}

export function setCookieConsent(choice: CookieConsentChoice): void {
  const persisted = safeStorage.setItem(COOKIE_CONSENT_KEY, choice);
  // Pamięć tylko jako zapas, gdy zapis się nie udał — przy działającym storage
  // źródłem prawdy pozostaje localStorage.
  sessionChoice = persisted ? null : choice;
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT, { detail: choice }));
}

export function hasAnalyticsConsent(): boolean {
  return getCookieConsent() === 'accepted';
}

export function subscribeToCookieConsent(
  listener: (choice: CookieConsentChoice) => void
): () => void {
  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<CookieConsentChoice>;
    listener(customEvent.detail);
  };

  window.addEventListener(COOKIE_CONSENT_EVENT, handler);
  return () => window.removeEventListener(COOKIE_CONSENT_EVENT, handler);
}
