import React, { useEffect, useRef, useState } from 'react';
import { matchPath, NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Calendar,
  Crown,
  Ellipsis,
  Home,
  LogOut,
  Search,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../hooks/useAuth';
import { preloadDashboardRoute } from '../../../utils/preloadDashboardRoute';
import './BottomNavigation.scss';

const primary = [
  { path: '/dashboard', label: 'nav.start', icon: Home },
  { path: '/dashboard/search', label: 'nav.search', icon: Search },
  { path: '/dashboard/events', label: 'nav.events', icon: Calendar },
  { path: '/dashboard/contacts', label: 'nav.contacts', icon: Users },
];

const secondary = [
  { path: '/dashboard/activities', label: 'nav.activities', icon: Activity },
  { path: '/dashboard/analytics', label: 'nav.analytics', icon: BarChart3 },
  { path: '/dashboard/plan', label: 'nav.plan', icon: Crown },
  { path: '/dashboard/settings', label: 'nav.settings', icon: Settings },
];

export default function BottomNavigation() {
  const { logout } = useAuth();
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setExpanded(false);
  }, [pathname]);

  useEffect(() => {
    if (!expanded) return;
    const wide = window.matchMedia('(min-width: 600px)');
    const close = () => setExpanded(false);
    const dismissOutside = (event: Event) => {
      if (!nav.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        more.current?.focus();
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', escape);
    wide.addEventListener('change', close);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', escape);
      wide.removeEventListener('change', close);
    };
  }, [expanded]);

  if (!matchPath('/dashboard/*', pathname)) return null;

  const moreActive = secondary.some(({ path }) =>
    matchPath({ path, end: false }, pathname)
  );
  const MoreIcon = expanded ? X : Ellipsis;

  function renderLink({ path, label, icon: Icon }: (typeof primary)[number]) {
    const preload = () => preloadDashboardRoute(path);
    return (
      <NavLink
        key={path}
        to={path}
        end={path === '/dashboard'}
        className="bottom-nav__item"
        aria-label={t(label)}
        onClick={() => setExpanded(false)}
        onMouseEnter={preload}
        onFocus={preload}
        onTouchStart={preload}
      >
        <span className="bottom-nav__icon">
          <Icon size={21} aria-hidden />
        </span>
        <span className="bottom-nav__label">{t(label)}</span>
      </NavLink>
    );
  }

  return (
    <nav ref={nav} className="bottom-nav" aria-label={t('nav.mobile')}>
      {primary.map(renderLink)}
      <button
        type="button"
        ref={more}
        className="bottom-nav__item bottom-nav__more"
        aria-label={t('nav.more')}
        aria-expanded={expanded}
        aria-controls="bottom-nav-extra"
        data-active={(!expanded && moreActive) || undefined}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="bottom-nav__icon">
          <MoreIcon size={22} aria-hidden />
        </span>
        <span className="bottom-nav__label">{t('nav.more')}</span>
      </button>
      <div id="bottom-nav-extra" className="bottom-nav__extra">
        {secondary.map(renderLink)}
        <button
          type="button"
          className="bottom-nav__item bottom-nav__logout"
          onClick={logout}
        >
          <span className="bottom-nav__icon">
            <LogOut size={21} aria-hidden />
          </span>
          <span className="bottom-nav__label">{t('nav.logout')}</span>
        </button>
      </div>
    </nav>
  );
}
