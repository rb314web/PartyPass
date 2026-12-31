import { tr } from '../../../../i18n/tr';
import React from 'react';
import './ReminderOptions.scss';

export const reminderLabel = (days: number) =>
  days === 7 ? tr('7 dni') : tr('24 godziny');

export default function ReminderOptions({
  days,
  onChange,
  start,
  deadline,
}: {
  days: number[];
  onChange: (days: number[]) => void;
  start: Date;
  deadline?: Date | null;
}) {
  const now = Date.now();
  const end = deadline?.getTime() ?? Infinity;
  return (
    <fieldset className="reminder-options">
      <legend>{tr('Automatyczne przypomnienia e‑mail')}</legend>
      <p>
        {tr('Tylko dla gości zaproszonych e-mailem przez PartyPass, którzy jeszcze nie odpowiedzieli. Wysyłka kończy się z upływem terminu RSVP.')}
      </p>
      {[7, 1].map(day => {
        const due = start.getTime() - day * 86400000;
        const reason =
          due + 3600000 <= now
            ? tr('Termin wysyłki minął')
            : Math.max(due, now) >= end
              ? tr('Po zamknięciu RSVP')
              : '';
        return (
          <label key={day}>
            <input
              type="checkbox"
              checked={days.includes(day)}
              onChange={e =>
                onChange(
                  e.target.checked
                    ? [...days, day].sort((a, b) => b - a)
                    : days.filter(n => n !== day)
                )
              }
            />
            <span>{tr('{{reminderLabel}} przed wydarzeniem', { reminderLabel: reminderLabel(day) })}</span>
            {reason && <small>{tr('{{reason}} · pominiemy', { reason })}</small>}
          </label>
        );
      })}
    </fieldset>
  );
}
