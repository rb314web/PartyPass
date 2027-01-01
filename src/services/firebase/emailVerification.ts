import { sendEmailVerification, type User } from 'firebase/auth';
import { auth } from '../../config/firebase';
import i18n from '../../i18n';
import EmailService from '../emailService';

/** Firebase Auth wysyła własne wiadomości po angielsku, jeśli nie podamy języka. */
export function setAuthEmailLanguage() {
  auth.languageCode = i18n.language;
}

/** Gdy serwer nie wyśle naszej wiadomości (awaria, limit), prosimy o zwykłą z Firebase. */
export async function sendVerificationEmail(account: User) {
  try {
    await EmailService.sendVerification(i18n.language);
  } catch {
    setAuthEmailLanguage();
    await sendEmailVerification(account);
  }
}

/** Serwer czyta potwierdzenie z tokenu, który po kliknięciu linku bywa nieaktualny do godziny. */
export async function refreshVerification(account: User) {
  await account.reload();
  if (account.emailVerified) await account.getIdToken(true);
  return account.emailVerified;
}
