import React from 'react';
import './ReminderOptions.scss';

export const reminderLabel = (days: number) =>
  days === 7 ? '7 dni' : '24 godziny';

export default function ReminderOptions({
  days,
  onChange,
  start,
  deadline,
}: {
  days: number[];
  onChange: (days: number[]) => void;
  start: string;
  deadline?: string;
}) {
  const now = Date.now();
  const end = deadline ? Date.parse(deadline) : Infinity;
  return (
    <fieldset className="reminder-options">
      <legend>Automatyczne przypomnienia e‑mail</legend>
      <p>
        Tylko dla gości zaproszonych e-mailem przez PartyPass, którzy jeszcze
        nie odpowiedzieli. Wysyłka kończy się z upływem terminu RSVP.
      </p>
      {[7, 1].map(day => {
        const due = Date.parse(start) - day * 86400000;
        const reason =
          due + 3600000 <= now
            ? 'Termin wysyłki minął'
            : due >= end
              ? 'Po zamknięciu RSVP'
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
            <span>{reminderLabel(day)} przed wydarzeniem</span>
            {reason && <small>{reason} · pominiemy</small>}
          </label>
        );
      })}
    </fieldset>
  );
}
