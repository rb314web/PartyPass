import { tr } from '../../../i18n/tr';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle, X } from 'lucide-react';
import './Toast.scss';

const icons = {
  success: CheckCircle,
  warning: AlertTriangle,
  error: AlertCircle,
};
export type ToastType = keyof typeof icons;

interface FeedbackProps {
  type: ToastType;
  children: React.ReactNode;
  onClose?: () => void;
  className?: string;
}

export function Feedback({
  type,
  children,
  onClose,
  className = '',
}: FeedbackProps) {
  const Icon = icons[type];
  const english = document.documentElement.lang.startsWith('en');
  return (
    <div
      className={`pp-feedback pp-feedback--${type} ${className}`}
      role={type === 'error' ? 'alert' : 'status'}
      aria-atomic="true"
    >
      <Icon className="pp-feedback__icon" size={20} aria-hidden="true" />
      <div className="pp-feedback__body">{children}</div>
      {onClose && (
        <button
          type="button"
          className="pp-feedback__close"
          onClick={onClose}
          aria-label={english ? 'Dismiss message' : tr('Zamknij komunikat')}
        >
          <X size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

interface ToastProps {
  message: string;
  onClose: () => void;
  duration?: number;
  type?: ToastType;
}

export default function Toast({
  message,
  onClose,
  duration = 5000,
  type = 'error',
}: ToastProps) {
  const close = useRef(onClose);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (hover || focus || duration <= 0) return;
    const timer = setTimeout(() => close.current(), duration);
    return () => clearTimeout(timer);
  }, [message, type, duration, hover, focus]);

  return createPortal(
    <div
      className="pp-toast-position"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
    >
      <Feedback
        type={type}
        onClose={onClose}
        className={`toast toast--${type}`}
      >
        {message}
      </Feedback>
    </div>,
    document.body
  );
}
