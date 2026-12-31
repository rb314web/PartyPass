import { tr } from '../../../../i18n/tr';
import React from 'react';
import { Check } from 'lucide-react';
import {
  classicCovers,
  occasionCovers,
  eventCovers,
  type EventCover,
} from '../../../../constants/eventCovers';
import '../shared/EventCover.scss';
import './CoverPicker.scss';

interface CoverPickerProps {
  value?: EventCover;
  onChange: (cover: EventCover) => void;
}

const groups = {
  Wszystkie: [...occasionCovers, ...classicCovers],
  Okazje: occasionCovers,
  Klasyczne: classicCovers,
};

export default function CoverPicker({ value, onChange }: CoverPickerProps) {
  const [group, setGroup] = React.useState<keyof typeof groups>('Wszystkie');
  const selected = eventCovers.find(([key]) => key === value);
  return (
    <fieldset className="cover-picker">
      <legend className="pp-label create-event__label">
        {tr('Motyw wydarzenia i zaproszenia')}
      </legend>
      <div
        className="cover-picker__filters"
        role="group"
        aria-label={tr('Rodzaj motywu')}
      >
        {(Object.keys(groups) as Array<keyof typeof groups>).map(name => (
          <button
            type="button"
            key={name}
            aria-pressed={group === name}
            onClick={() => setGroup(name)}
          >
            {tr(name)}
          </button>
        ))}
      </div>
      <p className="cover-picker__selection" aria-live="polite">
        {selected ? (
          <>
            {tr('Wybrany motyw')} <strong>{tr(selected[1])}</strong>
          </>
        ) : (
          tr('Wybierz motyw zamiast zdjęcia')
        )}
      </p>
      <div className="cover-picker__grid">
        {groups[group].map(([key, title]) => (
          <label key={key}>
            <input
              type="radio"
              name="coverPattern"
              value={key}
              checked={key === value}
              onChange={() => onChange(key)}
            />
            <span className="event-cover" data-pattern={key}>
              {key === value && <Check size={18} aria-hidden="true" />}
            </span>
            <span>{tr(title)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
