import { tr } from '../../../../i18n/tr';
import { Feedback } from '../../../common/Toast/Toast';
import React from 'react';
import { UserX } from 'lucide-react';
import { getPartyDisplayLabel } from '../../../../utils/partyInvitationUtils';
import { Contact, EventGuest } from '../../../../types';
import Modal from '../../../common/Modal/Modal';
import './DeleteGuestModal.scss';

interface DeleteGuestModalProps {
  open: boolean;
  guest: (EventGuest & { contact: Contact }) | null;
  onClose: () => void;
  onConfirm: () => void;
  isDeleting?: boolean;
}

const DeleteGuestModal: React.FC<DeleteGuestModalProps> = ({
  open,
  guest,
  onClose,
  onConfirm,
  isDeleting = false,
}) => {
  if (!guest) return null;
  const { contact } = guest;
  const present = guest.checkedInCount ?? 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr('Usuń gościa z wydarzenia')}
      size="sm"
      icon={<UserX size={24} />}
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
            {tr('Anuluj')}
          </button>
          <button
            type="button"
            className="pp-btn pp-btn--danger"
            onClick={onConfirm}
            disabled={isDeleting || present > 0}
          >
            {isDeleting ? tr('Usuwanie...') : tr('Usuń gościa')}
          </button>
        </>
      }
    >
      <div className="delete-guest-modal__contact-info">
        <div className="delete-guest-modal__avatar">
          {contact.firstName?.[0] || ''}
          {contact.lastName?.[0] || ''}
        </div>
        <div className="delete-guest-modal__details">
          <div className="delete-guest-modal__name">
            {getPartyDisplayLabel(guest) ||
              [contact.firstName, contact.lastName].join(' ')}
          </div>
          {contact.email && (
            <div className="delete-guest-modal__email">{contact.email}</div>
          )}
        </div>
      </div>
      <Feedback type="warning">
        <p className="delete-guest-modal__message">
          {present > 0 ? (
            <>
              {tr('Na miejscu: {{present}}. Przed usunięciem zaproszenia cofnij obecność w panelu wejścia.', { present })}
            </>
          ) : (
            <>
              {tr('Usunąć całe zaproszenie z wydarzenia?')}{' '}
              <strong>{tr('Ta akcja jest nieodwracalna.')}</strong>
            </>
          )}
        </p>
      </Feedback>
    </Modal>
  );
};

export default DeleteGuestModal;
