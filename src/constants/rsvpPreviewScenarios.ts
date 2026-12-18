import { formatAppDate, getAppLanguage } from '../utils/locale';
import { normalizeLanguage, type AppLanguage } from '../i18n';

export const RSVP_PREVIEW_SCENARIO_KEYS = ['birthday', 'meetup', 'gala'] as const;

export type RsvpPreviewScenarioKey = (typeof RSVP_PREVIEW_SCENARIO_KEYS)[number];

/**
 * Daty demo liczone względem „dziś”, żeby podgląd na landingu nigdy nie pokazywał
 * wydarzenia, które „już się odbyło”.
 */
const daysFromToday = (days: number, hours: number, minutes: number): Date => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hours, minutes, 0, 0);
  return date;
};

export const RSVP_PREVIEW_SCENARIO_DATES: Record<RsvpPreviewScenarioKey, Date> = {
  birthday: daysFromToday(18, 20, 0),
  meetup: daysFromToday(26, 18, 30),
  gala: daysFromToday(45, 15, 0),
};

export const RSVP_PREVIEW_SCENARIO_SELECTION: Record<RsvpPreviewScenarioKey, number> = {
  birthday: 0,
  meetup: 1,
  gala: 2,
};

export const RSVP_PREVIEW_SCENARIO_BACKGROUNDS: Record<RsvpPreviewScenarioKey, string> = {
  birthday: '/images/hero/birthday-1200.jpg',
  meetup: '/images/hero/party-1200.jpg',
  gala: '/images/hero/wedding-1200.jpg',
};

export interface RsvpPreviewScenarioState {
  index: number;
  overlayIndex: number | null;
  isCrossfading: boolean;
}

export const getRsvpPreviewScenarioBackground = (
  scenarioKey: RsvpPreviewScenarioKey
): string => RSVP_PREVIEW_SCENARIO_BACKGROUNDS[scenarioKey];

export const getRsvpPreviewScenarioBackgroundByIndex = (index: number): string =>
  getRsvpPreviewScenarioBackground(RSVP_PREVIEW_SCENARIO_KEYS[index]);

export const formatPreviewScenarioDate = (
  date: Date,
  language: string = getAppLanguage()
): string => {
  const locale = normalizeLanguage(language) as AppLanguage;
  const day = formatAppDate(date, { day: 'numeric', month: 'long' }, locale);
  const time = formatAppDate(
    date,
    {
      hour: '2-digit',
      minute: '2-digit',
      ...(locale === 'en' ? { hour12: true } : { hour12: false }),
    },
    locale
  );

  return `${day}, ${time}`;
};
