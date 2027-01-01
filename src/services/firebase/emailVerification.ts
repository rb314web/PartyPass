import { sendEmailVerification, type User } from 'firebase/auth';
import { auth } from '../../config/firebase';
import i18n from '../../i18n';

/** Firebase Auth wysyła własne wiadomości po angielsku, jeśli nie podamy języka. */
export function setAuthEmailLanguage() {
  auth.languageCode = i18n.language;
}

export function sendVerificationEmail(account: User) {
  setAuthEmailLanguage();
  return sendEmailVerification(account);
}

/** Serwer czyta potwierdzenie z tokenu, który po kliknięciu linku bywa nieaktualny do godziny. */
export async function refreshVerification(account: User) {
  await account.reload();
  if (account.emailVerified) await account.getIdToken(true);
  return account.emailVerified;
}
