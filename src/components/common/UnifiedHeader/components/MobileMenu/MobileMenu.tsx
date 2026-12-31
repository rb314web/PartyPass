import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import type { User } from '../../../../../types';
import LanguageSwitcher from '../../../LanguageSwitcher/LanguageSwitcher';
import { ThemeToggle } from '../../../ThemeToggle/ThemeToggle';
import {
  isPlainLeftClick,
  type NavigationItem,
} from '../NavigationLinks/NavigationLinks';
import './MobileMenu.scss';

interface MobileMenuProps {
  open: boolean;
  onClose: () => void;
  items: NavigationItem[];
  activeHref: string | null;
  user: User | null;
  logo: React.ReactNode;
  onItemClick: (item: NavigationItem) => void;
  onHome: () => void;
  onNavigate: (path: '/login' | '/register' | '/dashboard') => void;
  onLogout: () => void;
}

/** Native modal dialog: the browser handles focus, Escape and the inert page. */
const MobileMenu: React.FC<MobileMenuProps> = ({
  open,
  onClose,
  items,
  activeHref,
  user,
  logo,
  onItemClick,
  onHome,
  onNavigate,
  onLogout,
}) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const root = document.documentElement;
    element.showModal();
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = '';
      element.close();
    };
  }, [open]);

  // The dialog stays open until the panel has left, so every browser keeps it
  // (and its backdrop) above the page for the whole animation.
  const close = async () => {
    const element = dialog.current;
    if (!element?.open || element.hasAttribute('data-closing')) return;
    element.setAttribute('data-closing', '');
    await Promise.allSettled(element.getAnimations().map(a => a.finished));
    element.close();
    element.removeAttribute('data-closing');
  };

  // The page changes underneath first; the leaving panel then reveals it.
  const leave = (action: () => void) => {
    action();
    void close();
  };

  return (
    <dialog
      ref={dialog}
      className="nav-sheet"
      aria-label={t('header.mobileMenu.label')}
      onClose={onClose}
      onCancel={event => {
        event.preventDefault();
        void close();
      }}
      onClick={event => {
        // The panel fills the dialog, so this is a click on the backdrop.
        if (event.target === event.currentTarget) void close();
      }}
    >
      <div className="nav-sheet__panel">
        <div className="nav-sheet__top">
          <button
            type="button"
            className="nav-sheet__logo"
            aria-label={t('nav.homeAria')}
            onClick={() => leave(onHome)}
          >
            {logo}
          </button>
          <button
            type="button"
            className="nav-sheet__close"
            aria-label={t('header.mobileMenu.close')}
            onClick={() => void close()}
          >
            <X size={24} aria-hidden="true" />
          </button>
        </div>

        <nav className="nav-sheet__nav" aria-label={t('header.mobileMenu.explore')}>
          <ul>
            {items.map((item, index) => (
              <li
                key={item.href}
                style={{ '--i': index } as React.CSSProperties}
              >
                <a
                  href={pathname === '/' ? item.href : `/${item.href}`}
                  aria-current={
                    pathname === '/' && activeHref === item.href
                      ? 'location'
                      : undefined
                  }
                  onClick={event => {
                    if (!isPlainLeftClick(event)) return;
                    event.preventDefault();
                    leave(() => onItemClick(item));
                  }}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="nav-sheet__foot">
          <div className="nav-sheet__settings">
            <LanguageSwitcher compact />
            <ThemeToggle />
          </div>
          {user && (
            <p className="nav-sheet__user">
              <strong>
                {user.firstName} {user.lastName}
              </strong>
              <span>{user.email}</span>
            </p>
          )}
          <div className="nav-sheet__actions">
            <button
              type="button"
              className="nav-sheet__action"
              aria-current={pathname === '/login' ? 'page' : undefined}
              onClick={() =>
                user
                  ? void close().then(onLogout)
                  : leave(() => onNavigate('/login'))
              }
            >
              {user ? t('nav.logout') : t('auth.login')}
            </button>
            <button
              type="button"
              className="nav-sheet__action nav-sheet__action--primary"
              aria-current={pathname === '/register' ? 'page' : undefined}
              onClick={() =>
                leave(() => onNavigate(user ? '/dashboard' : '/register'))
              }
            >
              {user ? t('nav.dashboard') : t('landing.startFreeLong')}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};

export default MobileMenu;
