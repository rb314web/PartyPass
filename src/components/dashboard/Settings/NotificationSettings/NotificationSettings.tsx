import { tr } from '../../../../i18n/tr';
import { Feedback } from '../../../common/Toast/Toast';
// components/dashboard/Settings/NotificationSettings/NotificationSettings.tsx
import React, { useState, useEffect } from 'react';
import { Bell, ChevronDown, Mail, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../../hooks/useAuth';
import {
  UserSettingsService,
  UserNotificationSettings,
} from '../../../../services/firebase/userSettingsService';
import { NotificationTriggers } from '../../../../services/notificationTriggers';
import {
  SectionHeading,
  SettingsToggle,
  SettingsActions,
  type SaveStatus,
} from '../SettingsControls';
import './NotificationSettings.scss';

const NotificationSettings: React.FC = () => {
  const { user } = useAuth();

  const [settings, setSettings] = useState<UserNotificationSettings | null>(
    null
  );
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);

  const [testingPush, setTestingPush] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    type: 'email' | 'push';
    status: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const loadSettings = async () => {
      if (!user?.id) {
        setIsLoadingSettings(false);
        return;
      }

      setIsLoadingSettings(true);
      setLoadError('');

      try {
        const userSettings = await UserSettingsService.getUserSettings(user.id);
        setSettings(userSettings);
      } catch (error) {
        console.error('Error loading notification settings:', error);
        setLoadError(tr('Nie udało się załadować ustawień powiadomień.'));
      } finally {
        setIsLoadingSettings(false);
      }
    };

    void loadSettings();
  }, [user?.id, attempt]);

  const handleToggle = (
    key: 'guestResponses' | 'marketing' | 'systemUpdates',
    checked: boolean
  ) => {
    if (saveStatus === 'saving') return;
    setSettings(previous => {
      if (!previous) return previous;
      const changes =
        key === 'guestResponses'
          ? { enabled: true, guestResponses: checked, rsvpUpdates: checked }
          : { [key]: checked };
      return { ...previous, email: { ...previous.email, ...changes } };
    });
    setSaveStatus('idle');
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user?.id || !settings) return;
    setSaveStatus('saving');
    setSaveError('');

    try {
      await UserSettingsService.saveUserSettings(user.id, settings);
      setSaveStatus('saved');
    } catch (error) {
      console.error('Error saving settings:', error);
      setSaveError(
        error instanceof Error
          ? error.message
          : tr('Nie udało się zapisać ustawień powiadomień.')
      );
      setSaveStatus('error');
    }
  };

  const handleTestEmail = async () => {
    if (!user?.email) {
      setTestStatus({
        type: 'email',
        status: 'error',
        message: tr('Brak adresu e-mail użytkownika'),
      });
      return;
    }

    setTestingEmail(true);
    setTestStatus(null);

    try {
      await NotificationTriggers.sendTestEmail(
        user.email,
        user.displayName || tr('Użytkownik')
      );
      setTestStatus({
        type: 'email',
        status: 'success',
        message: tr('Wysłano testowy e-mail na {{email}}. Sprawdź swoją skrzynkę!', { email: user.email }),
      });
    } catch (error) {
      console.error('Error sending test email:', error);
      setTestStatus({
        type: 'email',
        status: 'error',
        message: tr('Nie udało się wysłać. Sprawdź konfigurację EmailJS.'),
      });
    } finally {
      setTestingEmail(false);
    }
  };

  const handleTestPush = async () => {
    setTestingPush(true);
    setTestStatus(null);

    try {
      if (!('Notification' in window)) {
        throw new Error(tr('Przeglądarka nie obsługuje lokalnych powiadomień.'));
      }
      const permission = Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
      if (permission !== 'granted') throw new Error(tr('Zezwól na powiadomienia w ustawieniach przeglądarki.'));
      new Notification('PartyPass', {
        body: tr('Test lokalnego powiadomienia przeglądarki.'),
        icon: '/logo192.png',
      });
      setTestStatus({ type: 'push', status: 'success', message: tr('Uruchomiono test na tym urządzeniu.') });
    } catch (error) {
      setTestStatus({ type: 'push', status: 'error', message: error instanceof Error ? error.message : tr('Nie udało się uruchomić testu.') });
    } finally {
      setTestingPush(false);
    }
  };

  if (loadError)
    return (
      <div className="settings__retry" role="alert">
        <span>{loadError}</span>
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={() => setAttempt(n => n + 1)}
        >
          {tr('Spróbuj ponownie')}
        </button>
      </div>
    );
  if (isLoadingSettings || !settings)
    return <p role="status">{tr('Ładowanie ustawień…')}</p>;

  const testResult = (channel: 'email' | 'push') =>
    testStatus?.type === channel && (
      <Feedback type={testStatus.status} onClose={() => setTestStatus(null)}>
        {testStatus.message}
      </Feedback>
    );

  return (
    <form className="notification-settings" onSubmit={handleSave}>
      <section className="settings-card" aria-label={tr('E-mail')}>
        <SectionHeading icon={Mail} title={tr('E-mail')} description={user?.email} />
        <SettingsToggle
          label={tr('Odpowiedzi gości')}
          description={tr('Gdy ktoś odpowie na zaproszenie.')}
          checked={
            settings.email.enabled &&
            settings.email.rsvpUpdates &&
            !!settings.email.guestResponses
          }
          onChange={value => handleToggle('guestResponses', value)}
        />
        <SettingsToggle
          label={tr('Aktualizacje systemowe')}
          description={tr('Ważne zmiany w działaniu PartyPass.')}
          checked={!!settings.email.systemUpdates}
          onChange={value => handleToggle('systemUpdates', value)}
        />
        <SettingsToggle
          label={tr('Marketing i promocje')}
          description={tr('Newsletter, porady i oferty specjalne.')}
          checked={!!settings.email.marketing}
          onChange={value => handleToggle('marketing', value)}
        />
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={handleTestEmail}
          disabled={testingEmail || !user?.email}
        >
          <Mail size={16} aria-hidden="true" />
          {testingEmail ? tr('Wysyłanie…') : tr('Wyślij testowy e-mail')}
        </button>
        {testResult('email')}
      </section>
      <section className="settings-card" aria-label={tr('Powiadomienia push')}>
        <SectionHeading
          icon={Bell}
          title={tr('Powiadomienia push')}
          description={tr('Automatyczne powiadomienia push są niedostępne. Test sprawdza tylko lokalne powiadomienia tej przeglądarki.')}
        />
        <button
          type="button"
          className="pp-btn pp-btn--outline"
          onClick={handleTestPush}
          disabled={testingPush}
        >
          <Bell size={16} aria-hidden="true" />
          {testingPush ? tr('Wysyłanie…') : tr('Sprawdź powiadomienie lokalne')}
        </button>
        {testResult('push')}
      </section>
      <details className="settings-card notification-settings__info">
        <summary>
          <Info size={18} aria-hidden="true" />
          {tr('SMS, przypomnienia i raporty')}
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <p>
          {tr('Powiadomienia SMS dla organizatora, automatyczne przypomnienia dla organizatora i tygodniowe podsumowania są niedostępne.')}
        </p>
        <p>
          {tr('Przypomnienia dla gości ustawisz podczas tworzenia lub edycji wydarzenia. Raport CSV możesz pobrać w')}{' '}
          <Link to="/dashboard/analytics">{tr('Analityce')}</Link>.
        </p>
      </details>
      <SettingsActions
        status={saveStatus}
        error={saveError}
        success={tr('Zapisano ustawienia powiadomień.')}
        dismiss={() => setSaveStatus('idle')}
        disabled={!user?.id}
      />
    </form>
  );
};
export default NotificationSettings;
