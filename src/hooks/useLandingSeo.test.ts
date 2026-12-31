/* eslint-disable testing-library/no-node-access -- test sprawdza tagi <meta> w <head>,
   których Testing Library nie odpytuje (to nie jest DOM komponentu). */
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from '../i18n';
import { changeAppLanguage } from '../i18n';
import { useLandingSeo } from './useLandingSeo';
import { OG_IMAGE_URL } from '../utils/documentMeta';

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(I18nextProvider, { i18n }, children);

describe('useLandingSeo', () => {
  beforeEach(async () => {
    await changeAppLanguage('pl');
    document.head.innerHTML = '';
    document.title = '';
  });

  it('sets Polish document title and meta tags', () => {
    renderHook(() => useLandingSeo(), { wrapper });

    expect(document.title).toBe('PartyPass — organizacja wydarzeń i RSVP');
    expect(document.documentElement.lang).toBe('pl');
    expect(
      document.querySelector('meta[name="description"]')?.getAttribute('content')
    ).toContain('organizuj wydarzenia');
    expect(
      document.querySelector('meta[property="og:locale"]')?.getAttribute('content')
    ).toBe('pl_PL');
    expect(
      document.querySelector('meta[property="og:image"]')?.getAttribute('content')
    ).toBe(OG_IMAGE_URL);
  });

  it('updates meta tags when language switches to English', async () => {
    renderHook(() => useLandingSeo(), { wrapper });

    await act(async () => {
      await changeAppLanguage('en');
    });

    expect(document.title).toBe('PartyPass — event management and RSVP');
    expect(document.documentElement.lang).toBe('en');
    expect(
      document.querySelector('meta[property="og:description"]')?.getAttribute('content')
    ).toContain('Manage guests');
    expect(
      document.querySelector('meta[property="og:locale"]')?.getAttribute('content')
    ).toBe('en_US');
    expect(
      document.querySelector('meta[property="og:url"]')?.getAttribute('content')
    ).toBe('https://partypass.pl/?lang=en');
  });

  it('keeps the URL in sync with the language and preserves the hash', async () => {
    window.history.replaceState({ key: 'r1' }, '', '/#pricing');
    renderHook(() => useLandingSeo(), { wrapper });
    expect(window.location.search).toBe('');

    await act(async () => {
      await changeAppLanguage('en');
    });
    expect(window.location.search).toBe('?lang=en');
    expect(window.location.hash).toBe('#pricing');
    expect(window.history.state).toEqual({ key: 'r1' });

    await act(async () => {
      await changeAppLanguage('pl');
    });
    expect(window.location.search).toBe('');

    window.history.replaceState(null, '', '/');
  });
});
