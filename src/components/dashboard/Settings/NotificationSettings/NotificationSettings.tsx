// components/dashboard/Settings/NotificationSettings/NotificationSettings.tsx
import React, { useState, useEffect } from 'react';
import {
  Bell,
  Mail,
  Smartphone,
  Globe,
  Save,
  Check,
  AlertCircle,
  CheckCircle,
} from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import { UserSettingsService, UserNotificationSettings } from '../../../../services/firebase/userSettingsService';
import { NotificationTriggers } from '../../../../services/notificationTriggers';
import PageHeader from '../../../common/PageHeader/PageHeader';
import './NotificationSettings.scss';

const NotificationSettings: React.FC = () => {
  const { user } = useAuth();
  
  const [settings, setSettings] = useState<UserNotificationSettings>({
    email: {
      enabled: true,
      eventReminders: true,
      rsvpUpdates: true,
      eventUpdates: true,
      weeklyDigest: false,
    },
    sms: {
      enabled: false,
      urgentOnly: true,
      eventReminders: false,
    },
    push: {
      enabled: true,
      eventReminders: true,
      rsvpUpdates: true,
      browserNotifications: true,
    },
    digest: {
      frequency: 'never',
      time: '09:00',
      includeAnalytics: true,
      includeUpcoming: true,
    },
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [saveStatus, setSaveStatus] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle');
  const [saveError, setSaveError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);

  const [testingPush, setTestingPush] = useState(false);
  const [testStatus, setTestStatus] = useState<{
    type: 'email' | 'sms' | 'push';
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
        setLoadError('Nie udało się załadować ustawień powiadomień.');
      } finally {
        setIsLoadingSettings(false);
      }
    };

    void loadSettings();
  }, [user?.id, attempt]);

  const handleToggle = (category: keyof typeof settings, setting: string) => {
    setSettings(prev => {
      if (category === 'email' && setting === 'guestResponses') {
        const enabled = !(prev.email.enabled && prev.email.rsvpUpdates && prev.email.guestResponses);
        return {...prev,email:{...prev.email,enabled:true,guestResponses:enabled,rsvpUpdates:enabled}};
      }
      return {...prev,[category]:{...prev[category],[setting]:!prev[category][setting as keyof (typeof prev)[typeof category]]}};
    });
    setSaveStatus('idle');
  };

  const handleSave = async () => {
    if (!user?.id) return;

    setIsLoading(true);
    setSaveStatus('saving');
    setSaveError('');

    try {
      await UserSettingsService.saveUserSettings(user.id, settings);
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 4000);
    } catch (error) {
      console.error('Error saving settings:', error);
      setSaveError(
        error instanceof Error
          ? error.message
          : 'Nie udało się zapisać ustawień powiadomień.'
      );
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 5000);
    } finally {
      setIsLoading(false);
    }
  };

  const handleTestEmail = async () => {
    if (!user?.email) {
      setTestStatus({
        type: 'email',
        status: 'error',
        message: 'Brak adresu email użytkownika',
      });
      setTimeout(() => setTestStatus(null), 5000);
      return;
    }

    setTestingEmail(true);
    setTestStatus(null);
    
    try {
      await NotificationTriggers.sendTestEmail(
        user.email,
        user.displayName || 'Użytkownik'
      );
      setTestStatus({
        type: 'email',
        status: 'success',
        message: `Test email wysłany na ${user.email}. Sprawdź swoją skrzynkę!`,
      });
      setTimeout(() => setTestStatus(null), 5000);
    } catch (error) {
      console.error('Error sending test email:', error);
      setTestStatus({
        type: 'email',
        status: 'error',
        message: 'Nie udało się wysłać. Sprawdź konfigurację EmailJS.',
      });
      setTimeout(() => setTestStatus(null), 5000);
    } finally {
      setTestingEmail(false);
    }
  };

  const handleTestPush = async () => {
    setTestingPush(true);
    setTestStatus(null);
    
    try {
      // Push notifications - użyj browser notification API
      if ('Notification' in window) {
        if (Notification.permission === 'granted') {
          new Notification('PartyPass - Test', {
            body: 'To jest testowe powiadomienie push! ✅',
            icon: '/logo192.png',
          });
          setTestStatus({
            type: 'push',
            status: 'success',
            message: 'Powiadomienie push wysłane! Sprawdź swoją przeglądarkę.',
          });
          setTimeout(() => setTestStatus(null), 5000);
        } else if (Notification.permission === 'default') {
          const permission = await Notification.requestPermission();
          if (permission === 'granted') {
            new Notification('PartyPass - Test', {
              body: 'To jest testowe powiadomienie push! ✅',
              icon: '/logo192.png',
            });
            setTestStatus({
              type: 'push',
              status: 'success',
              message: 'Powiadomienie push wysłane!',
            });
            setTimeout(() => setTestStatus(null), 5000);
          } else {
            setTestStatus({
              type: 'push',
              status: 'error',
              message: 'Musisz zezwolić na powiadomienia w przeglądarce.',
            });
            setTimeout(() => setTestStatus(null), 5000);
          }
        } else {
          setTestStatus({
            type: 'push',
            status: 'error',
            message: 'Powiadomienia są zablokowane w przeglądarce.',
          });
          setTimeout(() => setTestStatus(null), 5000);
        }
      } else {
        setTestStatus({
          type: 'push',
          status: 'error',
          message: 'Twoja przeglądarka nie obsługuje powiadomień push.',
        });
        setTimeout(() => setTestStatus(null), 5000);
      }
    } finally {
      setTestingPush(false);
    }
  };


  return (
    <div className="notification-settings">
      <PageHeader
        title="Powiadomienia"
        subtitle="Wybierz, jak chcesz otrzymywać informacje o wydarzeniach."
        icon={Bell}
        className="notification-settings__page-header"
      />

      {loadError ? (
        <div className="settings__retry" role="alert">
          <span>{loadError}</span>
          <button type="button" className="pp-btn pp-btn--outline" onClick={() => setAttempt(n => n + 1)}>
            Spróbuj ponownie
          </button>
        </div>
      ) : isLoadingSettings ? (
        <p role="status">Ładowanie ustawień…</p>
      ) : (
        <>
      {/* Email Notifications */}
      <div className="notification-settings__section">
        <div className="notification-settings__section-header">
          <div className="notification-settings__section-icon notification-settings__section-icon--email">
            <Mail size={20} />
          </div>
          <div>
            <h3>Powiadomienia e-mail</h3>
            <p>Przypomnienia i podsumowania tygodniowe nie są jeszcze dostępne.</p>
          </div>
        </div>

        <div className="notification-settings__options">
          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-1" className="notification-settings__option-title">
                Przypomnienia o wydarzeniach
              </span>
              <span className="notification-settings__option-description">
                Automatyczne przypomnienia nie są jeszcze dostępne.
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-1"
                disabled checked={false}
                onChange={() => handleToggle('email', 'eventReminders')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-2" className="notification-settings__option-title">
                Odpowiedzi gości
              </span>
              <span className="notification-settings__option-description">
                Natychmiastowe powiadomienia gdy goście odpowiadają na
                zaproszenia
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-2"
                checked={settings.email.enabled && settings.email.rsvpUpdates && !!settings.email.guestResponses}
                onChange={() => handleToggle('email', 'guestResponses')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-3" className="notification-settings__option-title">
                Tygodniowe podsumowanie
              </span>
              <span className="notification-settings__option-description">
                Statystyki wydarzeń, analityki i przegląd tygodnia
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-label="Podsumowanie tygodniowe — niedostępne"
                disabled checked={false}
                onChange={() => handleToggle('email', 'weeklyDigest')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-4" className="notification-settings__option-title">
                Aktualizacje systemowe
              </span>
              <span className="notification-settings__option-description">
                Ważne informacje o aktualizacjach i zmianach w aplikacji
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-4"
                checked={settings.email.systemUpdates}
                onChange={() => handleToggle('email', 'systemUpdates')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-5" className="notification-settings__option-title">
                Marketing i promocje
              </span>
              <span className="notification-settings__option-description">
                Nowości, porady, oferty specjalne i newsletter PartyPass
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-5"
                checked={settings.email.marketing}
                onChange={() => handleToggle('email', 'marketing')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>
        </div>
      </div>

      {/* SMS Notifications */}
      <div className="notification-settings__section">
        <div className="notification-settings__section-header">
          <div className="notification-settings__section-icon notification-settings__section-icon--sms">
            <Smartphone size={20} />
          </div>
          <div>
            <h3>Powiadomienia SMS · niedostępne</h3>
            <p>Najważniejsze powiadomienia wysyłane bezpośrednio na telefon</p>
          </div>
        </div>

        <div className="notification-settings__options">
          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-6" className="notification-settings__option-title">
                Przypomnienia o wydarzeniach
              </span>
              <span className="notification-settings__option-description">
                SMS przypomnienie 1 godzinę przed wydarzeniem
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-6"
                disabled checked={false}
                onChange={() => handleToggle('sms', 'eventReminders')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-7" className="notification-settings__option-title">
                Pilne odpowiedzi gości
              </span>
              <span className="notification-settings__option-description">
                SMS gdy goście odrzucają zaproszenie w ostatniej chwili
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-7"
                disabled checked={false}
                onChange={() => handleToggle('sms', 'guestResponses')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-8" className="notification-settings__option-title">
                Tylko sytuacje awaryjne
              </span>
              <span className="notification-settings__option-description">
                SMS tylko w przypadku problemów z wydarzeniem lub aplikacją
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-8"
                disabled checked={false}
                onChange={() => handleToggle('sms', 'emergencyOnly')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>
        </div>
      </div>

      {/* Push Notifications */}
      <div className="notification-settings__section">
        <div className="notification-settings__section-header">
          <div className="notification-settings__section-icon notification-settings__section-icon--push">
            <Bell size={20} />
          </div>
          <div>
            <h3>Powiadomienia push</h3>
            <p>
              Automatyczne przypomnienia push nie są dostępne.
            </p>
          </div>
        </div>

        <div className="notification-settings__options">
          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-9" className="notification-settings__option-title">
                Przypomnienia o wydarzeniach
              </span>
              <span className="notification-settings__option-description">
                Push powiadomienia przed nadchodzącymi wydarzeniami
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-label="Przypomnienia push — niedostępne"
                disabled checked={false}
                onChange={() => handleToggle('push', 'eventReminders')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-10" className="notification-settings__option-title">
                Odpowiedzi gości
              </span>
              <span className="notification-settings__option-description">
                Natychmiastowe push gdy goście akceptują lub odrzucają
                zaproszenia
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-10"
                checked={settings.push.guestResponses}
                onChange={() => handleToggle('push', 'guestResponses')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-11" className="notification-settings__option-title">
                Aktualizacje aplikacji
              </span>
              <span className="notification-settings__option-description">
                Powiadomienia o nowych funkcjach i ulepszeniach
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-11"
                checked={settings.push.appUpdates}
                onChange={() => handleToggle('push', 'appUpdates')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>

          <div className="notification-settings__option">
            <div className="notification-settings__option-info">
              <span id="notification-settings-12" className="notification-settings__option-title">
                Promocje marketingowe
              </span>
              <span className="notification-settings__option-description">
                Push powiadomienia o promocjach i nowych funkcjach
              </span>
            </div>
            <label className="notification-settings__toggle">
              <input
                type="checkbox"
                aria-labelledby="notification-settings-12"
                checked={settings.push.marketing}
                onChange={() => handleToggle('push', 'marketing')}
              />
              <span className="notification-settings__slider"></span>
            </label>
          </div>
        </div>
      </div>

      {/* Digest Settings */}
      <div className="notification-settings__section">
        <div className="notification-settings__section-header">
          <div className="notification-settings__section-icon notification-settings__section-icon--digest">
            <Globe size={20} />
          </div>
          <div>
            <h3>Podsumowania i raporty · niedostępne</h3>
            <p>Regularne przeglądy Twoich wydarzeń, statystyki i analizy</p>
          </div>
        </div>

        <p>Automatyczne wysyłanie raportów nie jest dostępne. Raport CSV możesz pobrać w Analityce.</p>
      </div>

      {/* Test Notifications */}
      <div className="notification-settings__section notification-settings__section--test">
        <div className="notification-settings__section-header">
          <div className="notification-settings__section-icon notification-settings__section-icon--test">
            <AlertCircle size={20} />
          </div>
          <div>
            <h3>Testuj powiadomienia</h3>
            <p>Wyślij testowe powiadomienia aby sprawdzić swoje ustawienia</p>
          </div>
        </div>

        <div className="notification-settings__test-buttons">
          <button 
            className="notification-settings__test-btn"
            onClick={handleTestEmail}
            disabled={testingEmail || !user?.email}
          >
            <Mail size={16} />
            {testingEmail ? 'Wysyłanie...' : 'Wyślij test email'}
          </button>
          <button 
            className="notification-settings__test-btn"
            onClick={handleTestPush}
            disabled={testingPush}
          >
            <Bell size={16} />
            {testingPush ? 'Wysyłanie...' : 'Wyślij test push'}
          </button>
        </div>

        {testStatus && (
          <div className={`notification-settings__test-status notification-settings__test-status--${testStatus.status}`}>
            {testStatus.status === 'success' ? (
              <CheckCircle size={18} />
            ) : (
              <AlertCircle size={18} />
            )}
            <span>{testStatus.message}</span>
          </div>
        )}
      </div>

      {/* Save Button */}
      <div className="notification-settings__actions">
        <div className="notification-settings__save-status">
          {saveStatus === 'saved' && (
            <span className="notification-settings__save-message notification-settings__save-message--success">
              <Check size={16} />
              Ustawienia zostały zapisane
            </span>
          )}
          {saveStatus === 'error' && (
            <span className="notification-settings__save-message notification-settings__save-message--error">
              <AlertCircle size={16} />
              {saveError || 'Wystąpił błąd podczas zapisywania'}
            </span>
          )}
        </div>

        <button
          className="notification-settings__save-btn"
          onClick={handleSave}
          disabled={isLoading || isLoadingSettings || !user?.id}
        >
          {isLoading ? (
            <div className="notification-settings__spinner"></div>
          ) : (
            <>
              <Save size={16} />
              Zapisz wszystkie ustawienia
            </>
          )}
        </button>
      </div>
        </>
      )}
    </div>
  );
};

export default NotificationSettings;
