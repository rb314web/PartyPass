// components/dashboard/Events/DuplicateEventModal/DuplicateEventModal.tsx
import React, { useState } from 'react';
import {
  Copy,
  Calendar,
  Users,
  FileText,
  Save,
  AlertCircle,
} from 'lucide-react';
import {
  eventZone,
  shiftedWallTime,
  fromWallTime,
} from '../../../../utils/eventWallTime';
import { Event } from '../../../../types';
import Modal from '../../../common/Modal/Modal';
import './DuplicateEventModal.scss';

interface DuplicateEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: Event;
  onDuplicate: (duplicateData: DuplicateEventData) => Promise<void>;
}

export interface DuplicateEventData {
  title: string;
  date: Date;
  includeGuests: boolean;
  guestAction: 'copy' | 'invite' | 'none';
  dateOffset: 'same' | 'tomorrow' | 'nextWeek' | 'nextMonth' | 'custom';
  customDate?: Date;
}

const DuplicateEventModal: React.FC<DuplicateEventModalProps> = ({
  isOpen,
  onClose,
  event,
  onDuplicate,
}) => {
  const zone = eventZone(event.timeZone);
  const choices = {
    same: shiftedWallTime(event.date, zone, 0),
    tomorrow: shiftedWallTime(event.date, zone, 1),
    nextWeek: shiftedWallTime(event.date, zone, 7),
    nextMonth: shiftedWallTime(event.date, zone, 0, 1),
  };
  const display = (value: string) =>
    value.slice(0, 10).split('-').reverse().join('.') + ', ' + value.slice(11);
  const [duplicateData, setDuplicateData] = useState<DuplicateEventData>({
    title: event.title + ' (kopia)',
    date: event.date,
    includeGuests: false,
    guestAction: 'none',
    dateOffset: 'nextWeek',
  });
  const [customDate, setCustomDate] = useState(choices.nextWeek.slice(0, 10));
  const [customTime, setCustomTime] = useState(choices.nextWeek.slice(11));
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleDateOffsetChange = (offset: DuplicateEventData['dateOffset']) => {
    setDuplicateData(prev => ({ ...prev, dateOffset: offset }));
    if (offset !== 'custom') {
      setCustomDate(choices[offset].slice(0, 10));
      setCustomTime(choices[offset].slice(11));
    }
  };

  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      setError('');
      const value =
        duplicateData.dateOffset === 'custom'
          ? customDate + 'T' + customTime
          : choices[duplicateData.dateOffset];
      const date = fromWallTime(value, zone, event.date);
      if (!Number.isFinite(date.getTime()))
        throw new Error('Sprawdź datę i godzinę w strefie ' + zone);
      await onDuplicate({ ...duplicateData, date });
      onClose();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Nie udało się skopiować wydarzenia.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title="Duplikuj wydarzenie"
      icon={<Copy size={24} />}
      size="lg"
      closeDisabled={isSubmitting}
    >
      <form onSubmit={handleSubmit} className="duplicate-modal__form">
        <div className="duplicate-modal__section">
          <h3>
            <FileText size={20} />
            Podstawowe informacje
          </h3>

          <div className="pp-field duplicate-modal__field">
            <label className="pp-label" htmlFor="title">
              Tytuł nowego wydarzenia
            </label>
            <input
              type="text"
              id="title"
              value={duplicateData.title}
              onChange={e =>
                setDuplicateData(prev => ({ ...prev, title: e.target.value }))
              }
              className="pp-input"
              placeholder="Wprowadź tytuł wydarzenia"
              required
            />
          </div>
        </div>

        <div className="duplicate-modal__section">
          <h3>
            <Calendar size={20} />
            Data wydarzenia
          </h3>

          <div className="duplicate-modal__date-options">
            <label className="duplicate-modal__radio">
              <input
                type="radio"
                value="same"
                checked={duplicateData.dateOffset === 'same'}
                onChange={e => handleDateOffsetChange(e.target.value as any)}
              />
              <span>
                Ta sama data ({display(choices.same)} {zone})
              </span>
            </label>

            <label className="duplicate-modal__radio">
              <input
                type="radio"
                value="tomorrow"
                checked={duplicateData.dateOffset === 'tomorrow'}
                onChange={e => handleDateOffsetChange(e.target.value as any)}
              />
              <span>Jutro ({display(choices.tomorrow)})</span>
            </label>

            <label className="duplicate-modal__radio">
              <input
                type="radio"
                value="nextWeek"
                checked={duplicateData.dateOffset === 'nextWeek'}
                onChange={e => handleDateOffsetChange(e.target.value as any)}
              />
              <span>Za tydzień ({display(choices.nextWeek)})</span>
            </label>

            <label className="duplicate-modal__radio">
              <input
                type="radio"
                value="nextMonth"
                checked={duplicateData.dateOffset === 'nextMonth'}
                onChange={e => handleDateOffsetChange(e.target.value as any)}
              />
              <span>Za miesiąc ({display(choices.nextMonth)})</span>
            </label>

            <label className="duplicate-modal__radio">
              <input
                type="radio"
                value="custom"
                checked={duplicateData.dateOffset === 'custom'}
                onChange={e => handleDateOffsetChange(e.target.value as any)}
              />
              <span>Inna data</span>
            </label>

            {duplicateData.dateOffset === 'custom' && (
              <div className="duplicate-modal__custom-date">
                <input
                  type="date"
                  aria-label="Data kopii"
                  required
                  value={customDate}
                  onChange={e => setCustomDate(e.target.value)}
                />
                <input
                  type="time"
                  aria-label="Godzina kopii"
                  required
                  value={customTime}
                  onChange={e => setCustomTime(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>

        <div className="duplicate-modal__section">
          <h3>
            <Users size={20} />
            Goście wydarzenia
          </h3>

          <div className="duplicate-modal__guest-options">
            <label className="duplicate-modal__checkbox">
              <input
                type="checkbox"
                checked={duplicateData.includeGuests}
                onChange={e => {
                  const include = e.target.checked;
                  setDuplicateData(prev => ({
                    ...prev,
                    includeGuests: include,
                    guestAction: include ? 'copy' : 'none',
                  }));
                }}
              />
              <span>Uwzględnij gości z oryginalnego wydarzenia</span>
            </label>

            {duplicateData.includeGuests && (
              <div className="duplicate-modal__guest-actions">
                <label className="duplicate-modal__radio">
                  <input
                    type="radio"
                    value="copy"
                    checked={duplicateData.guestAction === 'copy'}
                    onChange={e =>
                      setDuplicateData(prev => ({
                        ...prev,
                        guestAction: e.target.value as any,
                      }))
                    }
                  />
                  <span>Skopiuj listę gości (bez wysyłania zaproszeń)</span>
                </label>

                <label className="duplicate-modal__radio">
                  <input
                    type="radio"
                    value="invite"
                    checked={duplicateData.guestAction === 'invite'}
                    onChange={e =>
                      setDuplicateData(prev => ({
                        ...prev,
                        guestAction: e.target.value as any,
                      }))
                    }
                  />
                  <span>Skopiuj i wyślij nowe zaproszenia e-mailem</span>
                </label>
              </div>
            )}

            {event.guestCount > 0 && (
              <div className="duplicate-modal__guest-info">
                <AlertCircle size={16} />
                <span>Oryginalne wydarzenie ma {event.guestCount} gości</span>
              </div>
            )}
          </div>
        </div>

        {error && <p role="alert">{error}</p>}
        <div className="duplicate-modal__actions">
          <button
            type="button"
            onClick={onClose}
            className="pp-btn pp-btn--outline duplicate-modal__cancel"
          >
            Anuluj
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="pp-btn pp-btn--primary duplicate-modal__submit"
          >
            <Save size={20} />
            {isSubmitting ? 'Duplikowanie...' : 'Duplikuj wydarzenie'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default DuplicateEventModal;
