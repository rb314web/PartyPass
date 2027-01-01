import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { auth } from '../../../config/firebase';
import { tr } from '../../../i18n/tr';
import {
  refreshVerification,
  sendVerificationEmail,
} from '../../../services/firebase/emailVerification';
import Toast, { Feedback } from '../../common/Toast/Toast';
import './VerifyEmailBanner.scss';

export default function VerifyEmailBanner() {
  const account = auth.currentUser;
  const [verified, setVerified] = useState(account?.emailVerified ?? true);
  const location = useLocation();
  const navigate = useNavigate();
  const [confirmed, setConfirmed] = useState(location.state?.emailConfirmed === true);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

  // Komunikat z AuthAction pokazujemy raz, także po odświeżeniu strony.
  useEffect(() => {
    if (location.state?.emailConfirmed)
      navigate(location.pathname + location.search, { replace: true, state: null });
  }, [location, navigate]);

  // Link otwiera się zwykle w innej karcie, więc sprawdzamy go po powrocie do panelu.
  useEffect(() => {
    if (!account || verified) return;
    let active = true;
    const check = () =>
      refreshVerification(account).then(
        done => {
          if (!active || !done) return;
          setVerified(true);
          setConfirmed(true);
        },
        () => undefined
      );
    void check();
    window.addEventListener('focus', check);
    return () => {
      active = false;
      window.removeEventListener('focus', check);
    };
  }, [account, verified]);

  if (confirmed)
    return (
      <Toast
        type="success"
        duration={8000}
        message={tr('Adres e-mail potwierdzony. Możesz już wysyłać zaproszenia.')}
        onClose={() => setConfirmed(false)}
      />
    );
  if (!account || verified) return null;

  const resend = async () => {
    setStatus('sending');
    try {
      await sendVerificationEmail(account);
      setStatus('sent');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <div className="verify-email">
      <Feedback type={status === 'sent' ? 'success' : 'warning'}>
        <div className="verify-email__row">
          <span>
            {status === 'sent'
              ? tr('Wysłaliśmy nowy link na {{email}}. Sprawdź też spam.', { email: account.email })
              : status === 'failed'
                ? tr('Nie udało się wysłać linku. Spróbuj ponownie za kilka minut.')
                : tr('Potwierdź adres {{email}}, aby wysyłać zaproszenia. Link znajdziesz w swojej skrzynce.', { email: account.email })}
          </span>
          {status !== 'sent' && (
            <button
              type="button"
              className="pp-btn pp-btn--outline"
              onClick={() => void resend()}
              disabled={status === 'sending'}
            >
              {status === 'sending' ? tr('Wysyłanie…') : tr('Wyślij link ponownie')}
            </button>
          )}
        </div>
      </Feedback>
    </div>
  );
}
