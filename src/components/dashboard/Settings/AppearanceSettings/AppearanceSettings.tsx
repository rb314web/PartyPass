// components/dashboard/Settings/AppearanceSettings/AppearanceSettings.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Palette,
  Globe,
  Type,
  Sun,
  Moon,
  Monitor,
  CalendarDays,
} from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import appI18n, {
  changeAppLanguage,
  LANGUAGE_STORAGE_KEY,
  normalizeLanguage,
} from '../../../../i18n';
import {
  UserSettingsService,
  UserAppearanceSettings,
} from '../../../../services/firebase/userSettingsService';
import AccentColorSection from './AccentColorSection';
import {
  SectionHeading,
  SettingsActions,
  SettingsToggle,
  type SaveStatus,
} from '../SettingsControls';
import { useThemeContext } from '../../../common/ThemeProvider/ThemeProvider';
import './AppearanceSettings.scss';
import { safeStorage } from '../../../../utils/safeStorage';

// Kolory akcentu z wartościami CSS - stonowane odcienie
const accentColors = [
  {
    id: 'blue',
    name: 'Niebieski',
    value: '#5b7fd4',
    light: '#7a9ee3',
    dark: '#4663b8',
  },
  {
    id: 'purple',
    name: 'Fioletowy',
    value: '#8b7ab8',
    light: '#a594cc',
    dark: '#7461a0',
  },
  {
    id: 'green',
    name: 'Zielony',
    value: '#5ba083',
    light: '#75b89a',
    dark: '#477066',
  },
  {
    id: 'orange',
    name: 'Pomarańczowy',
    value: '#d4945b',
    light: '#e0ad7c',
    dark: '#b87a45',
  },
  {
    id: 'red',
    name: 'Czerwony',
    value: '#d4695b',
    light: '#e0857c',
    dark: '#b85145',
  },
  {
    id: 'teal',
    name: 'Morski',
    value: '#5ba8a0',
    light: '#7cbab4',
    dark: '#45827c',
  },
  {
    id: 'slate',
    name: 'Łupkowy',
    value: '#6b7a8f',
    light: '#8a96a8',
    dark: '#535f6f',
  },
];

const AppearanceSettings: React.FC = () => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { theme, setTheme } = useThemeContext();
  const [settings, setSettings] = useState<UserAppearanceSettings>(
    UserSettingsService.getDefaultAppearanceSettings()
  );
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');

  const applyCustomColor = useCallback((hexColor: string) => {
    const root = document.documentElement;
    const light = lightenColor(hexColor, 15);
    const dark = darkenColor(hexColor, 15);

    root.style.setProperty('--color-primary', hexColor);
    root.style.setProperty('--primary', hexColor);
    root.style.setProperty('--color-primary-light', light);
    root.style.setProperty('--primary-light', light);
    root.style.setProperty('--color-primary-dark', dark);
    root.style.setProperty('--primary-dark', dark);

    safeStorage.setItem('customAccentColor', hexColor);
    safeStorage.setItem('accentColor', 'custom');
  }, []);

  const applyAccentColor = useCallback((colorId: string) => {
    const color = accentColors.find(c => c.id === colorId);
    if (color) {
      const root = document.documentElement;
      root.style.setProperty('--color-primary', color.value);
      root.style.setProperty('--primary', color.value);
      root.style.setProperty('--color-primary-light', color.light);
      root.style.setProperty('--primary-light', color.light);
      root.style.setProperty('--color-primary-dark', color.dark);
      root.style.setProperty('--primary-dark', color.dark);

      safeStorage.setItem('accentColor', colorId);
      safeStorage.removeItem('customAccentColor');
    }
  }, []);

  // Zastosuj kolor akcentu przy montowaniu komponentu
  useEffect(() => {
    if (settings.accentColor === 'custom') {
      applyCustomColor(settings.customColor);
    } else {
      applyAccentColor(settings.accentColor);
    }
  }, [
    settings.accentColor,
    settings.customColor,
    applyAccentColor,
    applyCustomColor,
  ]);

  useEffect(() => {
    const loadSettings = async () => {
      if (!user?.id) {
        setIsLoadingSettings(false);
        return;
      }

      setIsLoadingSettings(true);
      setLoadError('');

      try {
        const saved = await UserSettingsService.getAppearanceSettings(user.id);
        const stored = safeStorage.getItem(LANGUAGE_STORAGE_KEY);
        const normalizedLanguage = stored
          ? normalizeLanguage(stored)
          : normalizeLanguage(saved.language);
        setSettings({
          ...saved,
          language: normalizedLanguage,
        });

        // Bieżący język czytamy w chwili wykonania (po await), a nie z domknięcia renderu.
        if (normalizeLanguage(appI18n.language) !== normalizedLanguage) {
          await changeAppLanguage(normalizedLanguage);
        }
      } catch (error) {
        console.error('Error loading appearance settings:', error);
        setLoadError('Nie udało się załadować ustawień wyglądu.');
      } finally {
        setIsLoadingSettings(false);
      }
    };

    void loadSettings();
  }, [user?.id, attempt]);

  const lightenColor = (hex: string, percent: number): string => {
    const num = parseInt(hex.replace('#', ''), 16);
    const amt = Math.round(2.55 * percent);
    const R = (num >> 16) + amt;
    const G = ((num >> 8) & 0x00ff) + amt;
    const B = (num & 0x0000ff) + amt;
    return (
      '#' +
      (
        0x1000000 +
        (R < 255 ? (R < 1 ? 0 : R) : 255) * 0x10000 +
        (G < 255 ? (G < 1 ? 0 : G) : 255) * 0x100 +
        (B < 255 ? (B < 1 ? 0 : B) : 255)
      )
        .toString(16)
        .slice(1)
    );
  };

  const darkenColor = (hex: string, percent: number): string => {
    const num = parseInt(hex.replace('#', ''), 16);
    const amt = Math.round(2.55 * percent);
    const R = (num >> 16) - amt;
    const G = ((num >> 8) & 0x00ff) - amt;
    const B = (num & 0x0000ff) - amt;
    return (
      '#' +
      (
        0x1000000 +
        (R > 0 ? R : 0) * 0x10000 +
        (G > 0 ? G : 0) * 0x100 +
        (B > 0 ? B : 0)
      )
        .toString(16)
        .slice(1)
    );
  };

  const handleSettingChange = (
    key: keyof UserAppearanceSettings,
    value: UserAppearanceSettings[keyof UserAppearanceSettings]
  ) => {
    if (saveStatus === 'saving') return;
    setSettings(prev => ({
      ...prev,
      [key]: value,
      ...(key === 'customColor' && { accentColor: 'custom' as const }),
    }));

    if (saveStatus === 'saved' || saveStatus === 'error') {
      setSaveStatus('idle');
      setSaveError('');
    }

    if (key === 'language' && typeof value === 'string') {
      void changeAppLanguage(normalizeLanguage(value));
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user?.id) return;

    setSaveStatus('saving');
    setSaveError('');

    try {
      await UserSettingsService.saveAppearanceSettings(user.id, settings);
      setSaveStatus('saved');
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Nie udało się zapisać ustawień wyglądu.';
      setSaveError(message);
      setSaveStatus('error');
    }
  };

  const languages = [
    { code: 'pl' as const, name: t('common.polish') },
    { code: 'en' as const, name: t('common.english') },
  ];

  if (loadError)
    return (
      <div className="settings__retry" role="alert">
        <span>{loadError}</span>
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={() => setAttempt(n => n + 1)}
        >
          Spróbuj ponownie
        </button>
      </div>
    );
  if (isLoadingSettings)
    return <p role="status">{t('settings.loadingSettings')}</p>;

  const dateExample = {
    'DD/MM/YYYY': '15/05/2027',
    'MM/DD/YYYY': '05/15/2027',
    'YYYY-MM-DD': '2027-05-15',
  }[settings.dateFormat];

  return (
    <form className="appearance-settings" onSubmit={handleSave}>
      <section className="settings-card appearance-settings__style">
        <SectionHeading icon={Palette} title={t('settings.appearanceTitle')} />
        <fieldset>
          <legend>Motyw na tym urządzeniu</legend>
          <div className="appearance-settings__themes">
            {(
              [
                { id: 'light', icon: Sun, label: 'Jasny' },
                { id: 'dark', icon: Moon, label: 'Ciemny' },
                { id: 'system', icon: Monitor, label: 'Systemowy' },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <label key={id} className="appearance-settings__theme">
                <input
                  type="radio"
                  name="theme"
                  value={id}
                  checked={theme === id}
                  onChange={() => setTheme(id)}
                />
                <span
                  className="appearance-settings__sample"
                  data-theme={id}
                  aria-hidden="true"
                >
                  <span />
                  <span />
                  <span />
                </span>
                <span>
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <AccentColorSection
          settings={settings}
          onSettingChange={handleSettingChange}
          accentColors={accentColors}
        />
      </section>

      <section className="settings-card appearance-settings__region">
        <SectionHeading icon={Globe} title={t('settings.languageRegion')} />
        <div className="settings-fields">
          <div className="pp-field">
            <label className="pp-label" htmlFor="interfaceLanguage">
              {t('settings.interfaceLanguage')}
            </label>
            <select
              id="interfaceLanguage"
              className="pp-select"
              value={normalizeLanguage(settings.language)}
              onChange={e =>
                handleSettingChange('language', e.target.value as 'pl' | 'en')
              }
            >
              {languages.map(lang => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </div>

          <div className="pp-field">
            <label className="pp-label" htmlFor="dateFormat">
              Format daty
            </label>
            <select
              id="dateFormat"
              className="pp-select"
              value={settings.dateFormat}
              onChange={e => handleSettingChange('dateFormat', e.target.value)}
            >
              <option value="DD/MM/YYYY">DD/MM/YYYY</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY</option>
              <option value="YYYY-MM-DD">YYYY-MM-DD</option>
            </select>
          </div>

          <div className="pp-field">
            <label className="pp-label" htmlFor="timeFormat">
              Format czasu
            </label>
            <select
              id="timeFormat"
              className="pp-select"
              value={settings.timeFormat}
              onChange={e => handleSettingChange('timeFormat', e.target.value)}
            >
              <option value="24h">24-godzinny (15:30)</option>
              <option value="12h">12-godzinny (3:30 PM)</option>
            </select>
          </div>

          <div className="pp-field">
            <label className="pp-label" htmlFor="currency">
              Waluta
            </label>
            <select
              id="currency"
              className="pp-select"
              value={settings.currency}
              onChange={e => handleSettingChange('currency', e.target.value)}
            >
              <option value="PLN">PLN (Polski złoty)</option>
              <option value="EUR">EUR (Euro)</option>
              <option value="USD">USD (Dolar amerykański)</option>
              <option value="GBP">GBP (Funt brytyjski)</option>
            </select>
          </div>
        </div>
      </section>

      <section className="settings-card appearance-settings__access">
        <SectionHeading icon={Type} title="Dostępność" />
        <SettingsToggle
          label="Tryb kompaktowy"
          description="Mniejsze odstępy między elementami."
          checked={settings.compactMode}
          onChange={value => handleSettingChange('compactMode', value)}
        />
        <SettingsToggle
          label="Ograniczone animacje"
          description="Mniej ruchu podczas korzystania z aplikacji."
          checked={settings.reducedMotion}
          onChange={value => handleSettingChange('reducedMotion', value)}
        />
        <SettingsToggle
          label="Wysoki kontrast"
          description="Wyraźniejsze granice i tekst."
          checked={settings.highContrast}
          onChange={value => handleSettingChange('highContrast', value)}
        />
      </section>

      <section className="settings-card appearance-settings__preview">
        <SectionHeading icon={CalendarDays} title="Podgląd wydarzenia" />
        <div
          className="appearance-settings__event"
          data-compact={settings.compactMode}
          data-contrast={settings.highContrast}
        >
          <div>
            <strong>Urodziny Ani</strong>
            <span>
              {dateExample} ·{' '}
              {settings.timeFormat === '24h' ? '19:00' : '7:00 PM'}
            </span>
          </div>
        </div>
      </section>
      <SettingsActions
        status={saveStatus}
        error={saveError}
        success="Zapisano ustawienia wyglądu."
        dismiss={() => setSaveStatus('idle')}
        disabled={!user?.id}
      />
    </form>
  );
};
export default AppearanceSettings;
