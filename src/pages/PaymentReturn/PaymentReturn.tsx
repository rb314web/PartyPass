import { useTranslation } from 'react-i18next';
import { tr } from '../../i18n/tr';
import { getIntlLocale } from '../../utils/locale';
// pages/PaymentReturn/PaymentReturn.tsx
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, X, AlertCircle, Loader } from 'lucide-react';
import autopayService, { type Payment } from '../../services/autopayService';
import './PaymentReturn.scss';

type PaymentStatus =
  | 'processing'
  | 'success'
  | 'failed'
  | 'cancelled'
  | 'review'
  | 'waiting';

const PaymentReturn: React.FC = () => {
  useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState<PaymentStatus>('processing');
  const [message, setMessage] = useState('');
  const [paymentDetails, setPaymentDetails] = useState<Payment | null>(null);

  useEffect(() => {
    setPaymentDetails(null);
    setStatus('processing');
    setMessage('');
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    const handlePaymentReturn = async () => {
      try {
        // Get payment details from URL parameters
        const paymentId =
          searchParams.get('OrderID') ?? searchParams.get('payment_id');

        if (!paymentId) {
          setStatus('failed');
          setMessage(tr('Brak identyfikatora płatności'));
          return;
        }

        // Verify payment status with Autopay
        const paymentStatus = await autopayService.getPaymentStatus(paymentId);
        if (stopped) return;
        setPaymentDetails(paymentStatus);
        switch (paymentStatus.status) {
          case 'confirmed':
            setStatus('success');
            setMessage(tr('Płatność została pomyślnie zrealizowana!'));
            break;
          case 'failed':
            setStatus('failed');
            setMessage(tr('Płatność nie powiodła się. Spróbuj ponownie.'));
            break;
          case 'review':
            setStatus('review');
            setMessage(tr('Sprawdzimy tę wpłatę. Nie płać ponownie. W kontakcie z obsługą podaj identyfikator zamówienia.'));
            break;
          case 'pending':
            setStatus('processing');
            setMessage(tr('Płatność jest w trakcie realizacji...'));
            // Check again after a delay
            if (++attempts < 10) timer = setTimeout(handlePaymentReturn, 3000);
            else {
              setStatus('waiting');
              setMessage(
                tr('Potwierdzenie jeszcze nie dotarło. Sprawdź później historię płatności.')
              );
            }
            break;
          default:
            setStatus('failed');
            setMessage(tr('Nieznany status płatności'));
        }
      } catch (error) {
        if (stopped) return;
        console.error('Payment return error:', error);
        // Błąd odczytu nic nie mówi o wpłacie, więc nie zachęcaj do płacenia ponownie.
        const code = (error as { code?: string })?.code;
        if (
          (code === 'unavailable' || code === 'deadline-exceeded') &&
          ++attempts < 10
        ) {
          timer = setTimeout(handlePaymentReturn, 3000);
          return;
        }
        setStatus('waiting');
        setMessage(
          tr('Nie udało się sprawdzić płatności. Zanim zapłacisz ponownie, zajrzyj do historii płatności.')
        );
      }
    };

    void handlePaymentReturn();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [searchParams]);

  const handleContinue = () => {
    if (status === 'success') window.location.replace('/dashboard/plan');
    else navigate('/dashboard/plan', { replace: true });
  };

  const getStatusIcon = () => {
    switch (status) {
      case 'success':
        return <Check size={64} className="payment-return__icon--success" />;
      case 'failed':
        return <X size={64} className="payment-return__icon--error" />;
      case 'review':
      case 'waiting':
      case 'cancelled':
        return (
          <AlertCircle size={64} className="payment-return__icon--warning" />
        );
      case 'processing':
      default:
        return (
          <Loader size={64} className="payment-return__icon--processing" />
        );
    }
  };

  const getStatusTitle = () => {
    switch (status) {
      case 'review':
        return tr('Płatność wymaga weryfikacji');
      case 'waiting':
        return tr('Oczekiwanie na potwierdzenie');
      case 'success':
        return tr('Płatność zakończona pomyślnie');
      case 'failed':
        return tr('Płatność nieudana');
      case 'cancelled':
        return tr('Płatność anulowana');
      case 'processing':
      default:
        return tr('Przetwarzanie płatności');
    }
  };

  return (
    <div className="payment-return">
      <div className="payment-return__container">
        <div className="payment-return__card">
          <div className="payment-return__icon">{getStatusIcon()}</div>

          <h1 className="payment-return__title">{getStatusTitle()}</h1>

          <p className="payment-return__message">{message}</p>

          {paymentDetails && (
            <div className="payment-return__details">
              <h3>{tr('Szczegóły płatności')}</h3>
              <div className="payment-return__detail-row">
                <span>{tr('Kwota:')}</span>
                <span>
                  {paymentDetails.amount} {paymentDetails.currency}
                </span>
              </div>
              <div className="payment-return__detail-row">
                <span>{tr('Identyfikator:')}</span>
                <span>{paymentDetails.id}</span>
              </div>
              {paymentDetails.created_at && (
                <div className="payment-return__detail-row">
                  <span>{tr('Data:')}</span>
                  <span>
                    {new Date(paymentDetails.created_at).toLocaleString(
                      getIntlLocale()
                    )}
                  </span>
                </div>
              )}
            </div>
          )}

          {status === 'review' && paymentDetails && (
            <a href={'mailto:support@partypass.pl?subject=PartyPass%20' + encodeURIComponent(paymentDetails.id)}>{tr('Napisz do obsługi')}</a>
          )}
          <div className="payment-return__actions">
            <button
              onClick={handleContinue}
              className={`payment-return__button payment-return__button--${status}`}
              disabled={status === 'processing'}
            >
              {status === 'processing' ? tr('Przetwarzanie...') : tr('Kontynuuj')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PaymentReturn;
