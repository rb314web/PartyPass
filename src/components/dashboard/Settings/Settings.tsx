import { tr } from '../../../i18n/tr';
// components/dashboard/Settings/Settings.tsx
import React, { Suspense, lazy } from 'react';
import {
  User,
  Bell,
  Shield,
  Palette,
  Settings as SettingsIcon,
} from 'lucide-react';
import PageHeader from '../../common/PageHeader/PageHeader';
import { DelayedSkeleton } from '../DashboardViewSkeleton/DashboardViewSkeleton';
import { SettingsTabs } from './SettingsTabs';
import { useDashboardViewMotion } from '../../../hooks/useDashboardViewMotion';

const ProfileSettings = lazy(() => import('./ProfileSettings/ProfileSettings'));
const NotificationSettings = lazy(
  () => import('./NotificationSettings/NotificationSettings')
);
const SecuritySettings = lazy(
  () => import('./SecuritySettings/SecuritySettings')
);
const AppearanceSettings = lazy(
  () => import('./AppearanceSettings/AppearanceSettings')
);

const tabs = [
  { id: 'profile', get label() { return tr('Profil'); }, icon: User, panel: ProfileSettings },
  {
    id: 'notifications',
    get label() { return tr('Powiadomienia'); },
    icon: Bell,
    panel: NotificationSettings,
  },
  {
    id: 'security',
    get label() { return tr('Bezpieczeństwo'); },
    icon: Shield,
    panel: SecuritySettings,
  },
  {
    id: 'appearance',
    get label() { return tr('Wygląd'); },
    icon: Palette,
    panel: AppearanceSettings,
  },
] as const;

const Settings: React.FC = () => {
  const { className: viewClassName } = useDashboardViewMotion({
    variant: 'shell',
    pageClass: 'settings',
  });

  return (
    <div className={viewClassName}>
      <PageHeader
        title={tr('Ustawienia')}
        subtitle={tr('Zarządzaj swoim kontem i preferencjami')}
        icon={SettingsIcon}
        className="settings__header"
      />

      <SettingsTabs id="settings" label={tr('Sekcje ustawień')} tabs={tabs}>
        {index => {
          const ActivePanel = tabs[index].panel;
          return (
            <Suspense fallback={<DelayedSkeleton variant="form" count={4} />}>
              <ActivePanel />
            </Suspense>
          );
        }}
      </SettingsTabs>
    </div>
  );
};

export default Settings;
