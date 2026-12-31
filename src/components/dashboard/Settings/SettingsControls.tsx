import { tr } from '../../../i18n/tr';
import React from 'react';
import { LoaderCircle, Save, type LucideIcon } from 'lucide-react';
import Toast, { Feedback } from '../../common/Toast/Toast';

export function SectionHeading({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
}) {
  return (
    <header className="settings-heading">
      <h2>
        <Icon size={20} aria-hidden="true" />
        {title}
      </h2>
      {description && <p>{description}</p>}
    </header>
  );
}

export function SettingsToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = React.useId();
  return (
    <label className="settings-toggle">
      <span>
        <span id={id}>{label}</span>
        <small id={id + '-hint'}>{description}</small>
      </span>
      <input
        type="checkbox"
        checked={checked}
        aria-labelledby={id}
        aria-describedby={id + '-hint'}
        onChange={event => onChange(event.target.checked)}
      />
    </label>
  );
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export function SettingsActions({
  status,
  error,
  success,
  dismiss,
  disabled,
  children,
}: {
  status: SaveStatus;
  error: string;
  success: string;
  dismiss: () => void;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  const saving = status === 'saving';
  return (
    <div className="settings-actions">
      {status === 'saved' && (
        <Toast type="success" message={success} onClose={dismiss} />
      )}
      {status === 'error' && (
        <Feedback type="error">
          {error || tr('Nie udało się zapisać zmian. Spróbuj ponownie.')}
        </Feedback>
      )}
      {children}
      <button
        type="submit"
        className="pp-btn pp-btn--primary"
        disabled={saving || disabled}
      >
        {saving ? (
          <LoaderCircle
            size={17}
            className="settings-spinner"
            aria-hidden="true"
          />
        ) : (
          <Save size={17} aria-hidden="true" />
        )}
        {saving ? tr('Zapisywanie…') : tr('Zapisz zmiany')}
      </button>
    </div>
  );
}
