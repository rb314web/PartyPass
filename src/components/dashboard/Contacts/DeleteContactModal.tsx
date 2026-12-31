import { tr } from '../../../i18n/tr';
import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Contact } from '../../../types';
import Modal from '../../common/Modal/Modal';
import './ContactDialogs.scss';
import './DeleteContactModal.scss';

interface DeleteContactModalProps {
  open: boolean;
  contact: Contact | null;
  onClose: () => void;
  onConfirm: () => void;
  isDeleting?: boolean;
  pending: boolean;
  eventCount: number;
  error?: string | null;
}

const DeleteContactModal: React.FC<DeleteContactModalProps> = ({
  open,
  contact,
  onClose,
  onConfirm,
  isDeleting = false,
  pending,
  eventCount,
  error,
}) => {
  const [seconds, setSeconds] = React.useState(5);
  React.useEffect(() => {
    if (!pending) {
      setSeconds(5);
      return;
    }
    const timer = setInterval(() => setSeconds(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [pending]);
  if (!contact) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr('Usuń kontakt')}
      size="sm"
      icon={<AlertTriangle size={24} />}
      iconVariant="danger"
      closeDisabled={isDeleting}
      footer={
        <>
          <button
            type="button"
            className="pp-btn pp-btn--outline"
            onClick={onClose}
            disabled={isDeleting}
          >
            {pending ? tr('Cofnij') : tr('Anuluj')}
          </button>
          {!pending && (
            <button
              type="button"
              className="pp-btn pp-btn--danger"
              onClick={onConfirm}
              disabled={isDeleting}
            >
              {isDeleting ? tr('Usuwanie...') : tr('Usuń kontakt')}
            </button>
          )}
        </>
      }
    >
      <div className="delete-contact-modal__contact-info">
        <div className="delete-contact-modal__avatar">
          {contact.firstName[0]}
          {contact.lastName[0]}
        </div>
        <div className="delete-contact-modal__details">
          <div className="delete-contact-modal__name">
            {contact.firstName} {contact.lastName}
          </div>
          <div className="delete-contact-modal__email">{contact.email}</div>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {pending ? (
        <p className="delete-contact-modal__message" role="status">
          {isDeleting
            ? tr('Usuwanie…')
            : tr('Usunięcie za {{seconds}} s. Zamknięcie okna anuluje operację.', { seconds })}
        </p>
      ) : (
        <p className="delete-contact-modal__message">
          {tr('Usunąć ten kontakt z listy?')}
          {!!eventCount && (
            <span>
              {tr('Powiązane wydarzenia: {{eventCount}}. Dane gościa i odpowiedzi RSVP pozostaną w wydarzeniach.', { eventCount })}
            </span>
          )}
          <span>{tr('Po potwierdzeniu masz 5 sekund na cofnięcie usunięcia.')}</span>
        </p>
      )}
    </Modal>
  );
};

export default DeleteContactModal;
