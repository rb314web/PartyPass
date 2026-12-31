import React from 'react';
import { CalendarX2 } from 'lucide-react';
import { Event } from '../../../../types';
import { tr } from '../../../../i18n/tr';
import Modal from '../../../common/Modal/Modal';

interface CancelEventModalProps {
  open: boolean;
  event: Event;
  onClose: () => void;
  onConfirm: () => void;
  isSaving: boolean;
}

const CancelEventModal: React.FC<CancelEventModalProps> = ({
  open,
  event,
  onClose,
  onConfirm,
  isSaving,
}) => (
  <Modal
    open={open}
    onClose={onClose}
    title={tr('Odwołaj wydarzenie')}
    size="sm"
    icon={<CalendarX2 size={24} />}
    iconVariant="danger"
    closeDisabled={isSaving}
    footer={
      <>
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={onClose}
          disabled={isSaving}
        >
          {tr('Wróć')}
        </button>
        <button
          type="button"
          className="pp-btn pp-btn--danger"
          onClick={onConfirm}
          disabled={isSaving}
        >
          {isSaving ? tr('Odwoływanie...') : tr('Odwołaj wydarzenie')}
        </button>
      </>
    }
  >
    <p>{tr('Czy na pewno chcesz odwołać „{{title}}”?', { title: event.title })}</p>
    <p>
      {tr(
        'Goście zobaczą informację o odwołaniu, gdy otworzą swoje zaproszenie, i nie będą mogli odpowiedzieć. Przypomnienia nie zostaną wysłane.'
      )}
    </p>
    <p>
      <strong>
        {tr('Nie wysyłamy gościom osobnej wiadomości, więc daj im znać.')}
      </strong>{' '}
      {tr('Lista gości zostaje, a wydarzenie możesz przywrócić do dnia, w którym miało się odbyć.')}
    </p>
  </Modal>
);

export default CancelEventModal;
