import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import pl from './locales/pl.json';
import { safeStorage } from '../utils/safeStorage';

export const SUPPORTED_LANGUAGES = ['pl', 'en'] as const;
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];
export const LANGUAGE_STORAGE_KEY = 'partypass-language';
export const DEFAULT_LANGUAGE: AppLanguage = 'pl';

export const normalizeLanguage = (value?: string | null): AppLanguage => {
  if (!value) return DEFAULT_LANGUAGE;
  const code = value.toLowerCase().split('-')[0];
  if (code === 'en') return 'en';
  return 'pl';
};

const getInitialLanguage = (): AppLanguage => {
  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;

  const urlLang = new URLSearchParams(window.location.search).get('lang');
  if (urlLang) return normalizeLanguage(urlLang);

  const stored = safeStorage.getItem(LANGUAGE_STORAGE_KEY);
  if (stored) return normalizeLanguage(stored);

  return normalizeLanguage(navigator.language);
};

type TranslationResource = Record<string, unknown>;

/**
 * Polski (domyślny) jest w paczce startowej; angielski pobieramy osobnym
 * chunkiem dopiero, gdy jest potrzebny — PL-owi użytkownicy go nie ściągają.
 */
const LANGUAGE_LOADERS: Record<AppLanguage, () => Promise<TranslationResource>> = {
  pl: async () => pl,
  en: () => import('./locales/en.json').then((module) => module.default),
};

export const ensureLanguageLoaded = async (language: AppLanguage): Promise<void> => {
  if (i18n.hasResourceBundle(language, 'translation')) return;
  const [resource, panel] = await Promise.all([
    LANGUAGE_LOADERS[language](),
    language === 'en' ? import('./locales/panel.en.json') : null,
  ]);
  if (panel) i18n.addResourceBundle(language, 'panel', panel.default);
  i18n.addResourceBundle(language, 'translation', resource, true, true);
};

export const changeAppLanguage = async (language: AppLanguage): Promise<void> => {
  await ensureLanguageLoaded(language);
  await i18n.changeLanguage(language);
  safeStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  document.documentElement.lang = language;
};

const initialLanguage = getInitialLanguage();

void i18n.use(initReactI18next).init({
  resources: {
    pl: { translation: pl },
  },
  // Nie ładuj zasobów dla języków, których bundla jeszcze nie ma (dodajemy je ręcznie).
  partialBundledLanguages: true,
  lng: initialLanguage,
  fallbackLng: DEFAULT_LANGUAGE,
  compatibilityJSON: 'v4',
  interpolation: {
    escapeValue: false,
  },
});

document.documentElement.lang = i18n.language;

/**
 * Rozwiązuje się, gdy tłumaczenia języka startowego są gotowe. Render aplikacji
 * czeka na to (dla PL natychmiast), więc użytkownik EN nie widzi mignięcia po polsku.
 * Gdy pobranie się nie uda, zostaje fallback PL.
 */
export const i18nReady: Promise<void> = ensureLanguageLoaded(initialLanguage).catch(() => {});

export default i18n;
