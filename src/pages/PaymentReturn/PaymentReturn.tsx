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
          setMessage('Brak identyfikatora płatności');
          return;
        }

        // Verify payment status with Autopay
        const paymentStatus = await autopayService.getPaymentStatus(paymentId);
        if (stopped) return;
        setPaymentDetails(paymentStatus);
        switch (paymentStatus.status) {
          case 'confirmed':
            setStatus('success');
            setMessage('Płatność została pomyślnie zrealizowana!');
            break;
          case 'failed':
            setStatus('failed');
            setMessage('Płatność nie powiodła się. Spróbuj ponownie.');
            break;
          case 'review':
            setStatus('review');
            setMessage('Sprawdzimy tę wpłatę. Nie płać ponownie. W kontakcie z obsługą podaj identyfikator zamówienia.');
            break;
          case 'pending':
            setStatus('processing');
            setMessage('Płatność jest w trakcie realizacji...');
            // Check again after a delay
            if (++attempts < 10) timer = setTimeout(handlePaymentReturn, 3000);
            else {
              setStatus('waiting');
              setMessage(
                'Potwierdzenie jeszcze nie dotarło. Sprawdź później historię płatności.'
              );
            }
            break;
          default:
            setStatus('failed');
            setMessage('Nieznany status płatności');
        }
      } catch (error) {
        if (stopped) return;
        console.error('Payment return error:', error);
        setStatus('failed');
        setMessage('Wystąpił błąd podczas weryfikacji płatności');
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
        return 'Płatność wymaga weryfikacji';
      case 'waiting':
        return 'Oczekiwanie na potwierdzenie';
      case 'success':
        return 'Płatność zakończona pomyślnie';
      case 'failed':
        return 'Płatność nieudana';
      case 'cancelled':
        return 'Płatność anulowana';
      case 'processing':
      default:
        return 'Przetwarzanie płatności';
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
              <h3>Szczegóły płatności</h3>
              <div className="payment-return__detail-row">
                <span>Kwota:</span>
                <span>
                  {paymentDetails.amount} {paymentDetails.currency}
                </span>
              </div>
              <div className="payment-return__detail-row">
                <span>Identyfikator:</span>
                <span>{paymentDetails.id}</span>
              </div>
              {paymentDetails.created_at && (
                <div className="payment-return__detail-row">
                  <span>Data:</span>
                  <span>
                    {new Date(paymentDetails.created_at).toLocaleString(
                      'pl-PL'
                    )}
                  </span>
                </div>
              )}
            </div>
          )}

          {status === 'review' && paymentDetails && (
            <a href={'mailto:support@partypass.pl?subject=PartyPass%20' + encodeURIComponent(paymentDetails.id)}>Napisz do obsługi</a>
          )}
          <div className="payment-return__actions">
            <button
              onClick={handleContinue}
              className={`payment-return__button payment-return__button--${status}`}
              disabled={status === 'processing'}
            >
              {status === 'processing' ? 'Przetwarzanie...' : 'Kontynuuj'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PaymentReturn;
