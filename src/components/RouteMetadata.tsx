import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SITE_URL, upsertMeta } from '../utils/documentMeta';

const pages: Record<string, [string, string]> = {
  '/login': ['auth.login', 'auth.loginSubtitle'],
  '/register': ['auth.register', 'auth.registerSubtitle'],
  '/forgot-password': ['auth.forgotTitle', 'auth.forgotSubtitle'],
  '/terms': ['legal.terms.title', 'legal.terms.subtitle'],
  '/privacy': ['legal.privacy.title', 'legal.privacy.subtitle'],
  '/rodo': ['legal.rodo.title', 'legal.rodo.subtitle'],
};

export default function RouteMetadata() {
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  const english = i18n.language === 'en';
  useEffect(() => {
    const path = pathname.replace(/\/+$/, '') || '/';
    const page = pages[path];
    const visible = path === '/' || !!page;
    const base = SITE_URL + (visible ? path : '/');
    const url = base + (english && visible ? '?lang=en' : '');
    const canonical = document.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]'
    );
    if (canonical) canonical.href = url;
    document
      .querySelectorAll<HTMLLinkElement>('link[hreflang]')
      .forEach(link => {
        link.href = base + (link.hreflang === 'en' ? '?lang=en' : '');
      });
    upsertMeta('name', 'robots', visible ? 'index,follow' : 'noindex,nofollow');
    if (path === '/') return;
    const title = page ? t(page[0]) + ' | PartyPass' : 'PartyPass';
    const description = page ? t(page[1]) : 'PartyPass';
    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('property', 'og:locale', english ? 'en_US' : 'pl_PL');
    upsertMeta('property', 'og:locale:alternate', english ? 'pl_PL' : 'en_US');
    for (const prefix of ['og:', 'twitter:']) {
      upsertMeta('property', prefix + 'title', title);
      upsertMeta('property', prefix + 'description', description);
      upsertMeta('property', prefix + 'url', url);
    }
  }, [pathname, english, t]);
  return null;
}
