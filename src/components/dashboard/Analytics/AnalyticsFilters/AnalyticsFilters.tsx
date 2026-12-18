// components/dashboard/Analytics/AnalyticsFilters/AnalyticsFilters.tsx
import React, { useState } from 'react';
import { Filter, X, Search, ChevronDown, RotateCcw } from 'lucide-react';
import './AnalyticsFilters.scss';

export interface AnalyticsFiltersData {
  dateRange: {
    start: Date | null;
    end: Date | null;
  };
  eventTypes: string[];
  locations: string[];
  guestCountRange: {
    min: number;
    max: number | null;
  };
  status: string[];
  searchQuery: string;
}

interface AnalyticsFiltersProps {
  filters: AnalyticsFiltersData;
  onFiltersChange: (filters: AnalyticsFiltersData) => void;
  availableEventTypes: string[];
  availableLocations: string[];
  className?: string;
}

const AnalyticsFilters: React.FC<AnalyticsFiltersProps> = ({
  filters,
  onFiltersChange,
  availableEventTypes,
  availableLocations,
  className = '',
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const update = (patch: Partial<AnalyticsFiltersData>) =>
    onFiltersChange({ ...filters, ...patch });
  const { dateRange, guestCountRange, searchQuery } = filters;
  const statuses: Record<string, string> = {
    active: 'Aktywne',
    completed: 'Zakończone',
    cancelled: 'Anulowane',
    draft: 'Szkice',
  };
  const groups = [
    { field: 'status', label: 'Status', items: Object.keys(statuses) },
    {
      field: 'eventTypes',
      label: 'Rodzaj wydarzenia',
      items: availableEventTypes,
    },
    { field: 'locations', label: 'Lokalizacja', items: availableLocations },
  ] as const;
  const resetRange = { min: 0, max: null };
  const resetDates = { start: null, end: null };
  const chips: { label: string; remove: () => void }[] = [];
  const toggle = (field: (typeof groups)[number]['field'], value: string) => {
    const values = filters[field];
    update({
      [field]: values.includes(value)
        ? values.filter(v => v !== value)
        : [...values, value],
    });
  };
  for (const { field, label } of groups)
    for (const value of filters[field])
      chips.push({
        label: label + ' · ' + (field === 'status' ? statuses[value] : value),
        remove: () => toggle(field, value),
      });
  if (dateRange.start || dateRange.end)
    chips.push({
      label: [
        dateRange.start && 'Od ' + dateRange.start.toLocaleDateString('pl-PL'),
        dateRange.end && 'Do ' + dateRange.end.toLocaleDateString('pl-PL'),
      ]
        .filter(Boolean)
        .join(' · '),
      remove: () => update({ dateRange: resetDates }),
    });
  if (guestCountRange.min || guestCountRange.max !== null)
    chips.push({
      label:
        'Goście · ' +
        guestCountRange.min +
        ' – ' +
        (guestCountRange.max ?? '∞'),
      remove: () => update({ guestCountRange: resetRange }),
    });
  const reset = () =>
    update({
      status: [],
      eventTypes: [],
      locations: [],
      guestCountRange: resetRange,
      dateRange: resetDates,
      searchQuery: '',
    });
  return (
    <section
      aria-label="Filtry raportu"
      className={'analytics-filters ' + className}
    >
      <div className="analytics-filters__bar">
        <div className="analytics-filters__search">
          <Search size={21} aria-hidden />
          <input
            type="search"
            aria-label="Szukaj w analityce"
            placeholder="Wydarzenie lub miejsce"
            value={searchQuery}
            onChange={e => update({ searchQuery: e.target.value })}
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Wyczyść wyszukiwanie"
              onClick={() => update({ searchQuery: '' })}
            >
              <X size={18} />
            </button>
          )}
        </div>
        <button
          type="button"
          aria-expanded={isExpanded}
          aria-controls="report-options"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          <Filter size={17} />
          Filtry{chips.length > 0 && ' (' + chips.length + ')'}
          <ChevronDown size={16} />
        </button>
        <button
          type="button"
          aria-label="Resetuj filtry"
          title="Resetuj filtry"
          disabled={!chips.length && !searchQuery}
          onClick={reset}
        >
          <RotateCcw size={17} />
        </button>
      </div>
      <div
        id="report-options"
        hidden={!isExpanded}
        className="analytics-filters__options"
      >
        <fieldset>
          <legend>Data wydarzenia</legend>
          <div className="analytics-filters__pair">
            {(['start', 'end'] as const).map(key => (
              <label key={key}>
                {key === 'start' ? 'Od' : 'Do'}
                <input
                  type="date"
                  value={dateRange[key]?.toLocaleDateString('sv-SE') ?? ''}
                  onChange={e =>
                    update({
                      dateRange: {
                        ...dateRange,
                        [key]: e.target.value
                          ? new Date(e.target.value + 'T00:00:00')
                          : null,
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Liczba gości</legend>
          <div className="analytics-filters__pair">
            {(['min', 'max'] as const).map(key => (
              <label key={key}>
                {key === 'min' ? 'Minimum' : 'Maksimum'}
                <input
                  type="number"
                  min="0"
                  placeholder={key === 'min' ? '0' : 'Bez limitu'}
                  value={
                    key === 'min' && !guestCountRange.min
                      ? ''
                      : (guestCountRange[key] ?? '')
                  }
                  onChange={e =>
                    update({
                      guestCountRange: {
                        ...guestCountRange,
                        [key]: e.target.value
                          ? Math.max(0, Math.floor(Number(e.target.value)))
                          : key === 'min'
                            ? 0
                            : null,
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </fieldset>
        {groups.map(({ field, label, items }) => (
          <fieldset key={field}>
            <legend>{label}</legend>
            <div className="analytics-filters__list">
              {!items.length && 'Brak danych'}
              {items.map(item => (
                <label key={item}>
                  <input
                    type="checkbox"
                    checked={filters[field].includes(item)}
                    onChange={() => toggle(field, item)}
                  />
                  {field === 'status' ? statuses[item] : item}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      {!!chips.length && (
        <div className="analytics-filters__chips">
          {chips.map(({ label, remove }) => (
            <button
              type="button"
              key={label}
              aria-label={'Usuń filtr ' + label}
              onClick={remove}
            >
              {label}
              <X size={14} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
export default AnalyticsFilters;
