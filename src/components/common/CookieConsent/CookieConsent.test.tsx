import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CookieConsent from './CookieConsent';
import { COOKIE_CONSENT_KEY } from '../../../services/cookieConsent';

vi.mock('../../../services/appAnalytics', () => ({ enableAppAnalytics: vi.fn() }));

const renderBanner = () =>
  render(
    <MemoryRouter>
      <CookieConsent />
    </MemoryRouter>
  );

describe('CookieConsent', () => {
  beforeEach(() => localStorage.clear());

  it('is exposed as a named region (not a modal dialog)', () => {
    renderBanner();

    expect(screen.getByRole('region', { name: /pliki cookie i analityka/i })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stores the choice and hides after accepting', () => {
    renderBanner();

    fireEvent.click(screen.getByRole('button', { name: /akceptuję analitykę/i }));

    expect(localStorage.getItem(COOKIE_CONSENT_KEY)).toBe('accepted');
    expect(screen.queryByRole('region', { name: /pliki cookie/i })).not.toBeInTheDocument();
  });
});
