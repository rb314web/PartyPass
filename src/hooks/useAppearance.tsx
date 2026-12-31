import { getIntlLocale } from '../utils/locale';
import { wallTime } from '../utils/eventWallTime';
import React, { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './useAuth';
import { UserSettingsService, type UserAppearanceSettings } from '../services/firebase/userSettingsService';

type Formats = Pick<UserAppearanceSettings, 'dateFormat' | 'timeFormat'>;

export function createDateFormats(settings?: Formats) {
  function date(value: Date, timeZone?: string) {
    if (!settings) return value.toLocaleDateString(getIntlLocale(), {timeZone});
    const [year, month, day] = timeZone
      ? wallTime(value, timeZone).slice(0,10).split('-')
      : [String(value.getFullYear()), String(value.getMonth()+1).padStart(2,'0'), String(value.getDate()).padStart(2,'0')];
    if (settings.dateFormat === 'YYYY-MM-DD') return [year,month,day].join('-');
    if (settings.dateFormat === 'MM/DD/YYYY') return [month,day,year].join('/');
    return [day,month,year].join('/');
  }
  function time(value: Date, timeZone?: string) {
    const short = settings?.timeFormat === '12h';
    return value.toLocaleTimeString(short ? 'en-US' : getIntlLocale(), {
      timeZone, hour: short ? 'numeric' : '2-digit', minute: '2-digit', hour12: short,
    });
  }
  return {date, time};
}

const FormatsContext = createContext(createDateFormats());
export const useDateFormats = () => useContext(FormatsContext);

export function DashboardAppearance({children}: {children: ReactNode}) {
  const {user} = useAuth();
  const {data} = useQuery({
    ...UserSettingsService.appearanceQuery(user?.id ?? ''),
    enabled: !!user?.id,
  });
  const formats = React.useMemo(() => createDateFormats(data), [data]);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('pp-compact', !!data?.compactMode);
    root.classList.toggle('pp-contrast', !!data?.highContrast);
    root.classList.toggle('pp-reduce-motion', !!data?.reducedMotion);
    return () => root.classList.remove('pp-compact', 'pp-contrast', 'pp-reduce-motion');
  }, [data]);
  return <FormatsContext.Provider value={formats}>{children}</FormatsContext.Provider>;
}
