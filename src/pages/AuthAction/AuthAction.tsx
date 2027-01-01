import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import { applyActionCode } from 'firebase/auth';
import { auth } from '../../config/firebase';
import { refreshVerification } from '../../services/firebase/emailVerification';
import AuthSheet from '../../components/auth/ui/AuthSheet';
import { Feedback } from '../../components/common/Toast/Toast';

type Result = 'working' | 'confirmed' | 'expired' | 'failed';
const EXPIRED = ['auth/invalid-action-code', 'auth/expired-action-code'];

/**
 * Cel linków z wiadomości Firebase Auth („action URL” w szablonach e-mail).
 * Adres jest wspólny dla wszystkich szablonów, więc reset hasła i pozostałe
 * operacje oddajemy domyślnej stronie Firebase.
 */
export default function AuthAction() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [result, setResult] = useState<Result>('working');
  const [signedIn, setSignedIn] = useState(false);
  // Kod działa raz, a StrictMode uruchamia efekt dwukrotnie.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = params.get('oobCode') ?? '';
    const mode = params.get('mode');
    if (mode && mode !== 'verifyEmail') {
      window.location.replace(
        `https://${auth.app.options.authDomain}/__/auth/action${window.location.search}`
      );
      return;
    }

    void (async () => {
      const outcome: Result = await applyActionCode(auth, code).then(
        () => 'confirmed' as const,
        error => (!code || EXPIRED.includes(error?.code) ? 'expired' : 'failed')
      );
      await auth.authStateReady();
      const account = auth.currentUser;
      setSignedIn(Boolean(account));
      // Drugie kliknięcie tego samego linku też kończy się w panelu, jeśli adres jest potwierdzony.
      if (account && (await refreshVerification(account).catch(() => false))) {
        navigate('/dashboard', { replace: true, state: { emailConfirmed: true } });
        return;
      }
      setResult(outcome);
    })();
  }, [navigate, params]);

  return (
    <AuthSheet
      title={t(`auth.action.${result}.title`)}
      subtitle={t(`auth.action.${result}.subtitle`)}
    >
      {result === 'working' ? (
        <span className="gate__spinner" aria-hidden="true" />
      ) : (
        <div className="gate__form">
          <Feedback type={result === 'confirmed' ? 'success' : 'warning'}>
            {t(`auth.action.${result}.message`)}
          </Feedback>
          {result === 'failed' ? (
            <button
              type="button"
              className="gate__btn gate__btn--block"
              onClick={() => window.location.reload()}
            >
              {t('rsvp.errors.retry')}
            </button>
          ) : (
            <Link
              to={signedIn ? '/dashboard' : '/login'}
              className="gate__btn gate__btn--block"
            >
              <span>{t(signedIn ? 'auth.action.toDashboard' : 'auth.action.toLogin')}</span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </AuthSheet>
  );
}
