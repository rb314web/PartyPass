import React from 'react';
import { Check } from 'lucide-react';
import {
  eventCovers,
  type EventCover,
} from '../../../../constants/eventCovers';
import '../shared/EventCover.scss';
import './CoverPicker.scss';

interface CoverPickerProps {
  value?: EventCover;
  onChange: (cover: EventCover) => void;
}

export default function CoverPicker({ value, onChange }: CoverPickerProps) {
  return (
    <fieldset className="cover-picker">
      <legend className="pp-label create-event__label">
        Okładka wydarzenia
      </legend>
      <div className="cover-picker__grid">
        {eventCovers.map(([key, title]) => (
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
            <span>{title}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
