import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  Crown,
  LayoutDashboard,
  LogOut,
  Settings,
} from 'lucide-react';
import type { User } from '../../../types';
import './UserMenu.scss';

const PLAN_LABELS = {
  starter: 'Starter',
  pro: 'Pro',
  enterprise: 'Enterprise',
} as const;

interface UserMenuProps {
  user: Pick<
    User,
    'email' | 'firstName' | 'lastName' | 'avatar' | 'planType'
  >;
  onLogout: () => void;
}

/** Account button with a short list of links; CSS animates both directions. */
const UserMenu: React.FC<UserMenuProps> = ({ user, onLogout }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const close = () => setOpen(false);
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ');
  const initials = [user.firstName, user.lastName]
    .map(name => name?.charAt(0) ?? '')
    .join('');

  return (
    <div
      ref={root}
      className={`user-menu${open ? ' user-menu--open' : ''}`}
      onBlur={event => {
        // Tabbing past the last item leaves the menu.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="user-menu__trigger"
        aria-label={`${t('header.accountMenu')}: ${fullName || user.email}`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(value => !value)}
      >
        <span className="user-menu__avatar" aria-hidden="true">
          {user.avatar ? <img src={user.avatar} alt="" /> : initials}
        </span>
        <span className="user-menu__name">{user.firstName || user.email}</span>
        <ChevronDown
          size={16}
          className="user-menu__chevron"
          aria-hidden="true"
        />
      </button>

      <div id={panelId} className="user-menu__panel">
        <p className="user-menu__account">
          {fullName && <strong>{fullName}</strong>}
          <span>{user.email}</span>
        </p>
        <nav className="user-menu__group" aria-label={t('header.accountMenu')}>
          <Link className="user-menu__item" to="/dashboard" onClick={close}>
            <LayoutDashboard size={18} aria-hidden="true" />
            {t('nav.dashboard')}
          </Link>
          <Link className="user-menu__item" to="/dashboard/plan" onClick={close}>
            <Crown size={18} aria-hidden="true" />
            {t('nav.plan')}
            <span className="user-menu__plan">
              {PLAN_LABELS[user.planType] ?? PLAN_LABELS.starter}
            </span>
          </Link>
          <Link
            className="user-menu__item"
            to="/dashboard/settings"
            onClick={close}
          >
            <Settings size={18} aria-hidden="true" />
            {t('nav.settings')}
          </Link>
        </nav>
        <div className="user-menu__group">
          <button
            type="button"
            className="user-menu__item user-menu__item--logout"
            onClick={() => {
              close();
              onLogout();
            }}
          >
            <LogOut size={18} aria-hidden="true" />
            {t('nav.logout')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default React.memo(UserMenu);
