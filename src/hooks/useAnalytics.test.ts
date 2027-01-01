import { initAnalytics, trackEvent, trackPageView } from './useAnalytics';
import { COOKIE_CONSENT_KEY } from '../services/cookieConsent';

vi.mock('../config/env', () => ({ readEnv: () => 'G-TEST' }));

afterEach(() => {
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  delete window.gtag;
});

it.each(['/rsvp/example', '/payment/return?OrderID=example', '/RSVP/example'])(
  'skips initialization and tracking on %s',
  url => {
    window.history.replaceState({}, '', url);
    localStorage.setItem(COOKIE_CONSENT_KEY, 'accepted');
    initAnalytics();
    expect(window.gtag).toBeUndefined();
    window.gtag = vi.fn();
    trackPageView(url);
    trackEvent('test');
    expect(window.gtag).not.toHaveBeenCalled();
  }
);

it('queues gtag commands as an arguments object', () => {
  localStorage.setItem(COOKIE_CONSENT_KEY, 'accepted');
  initAnalytics();
  expect(window.dataLayer.map(entry => Object.prototype.toString.call(entry)))
    .toEqual(['[object Arguments]', '[object Arguments]']);
});

it('omits query and fragment from a regular page view', () => {
  window.history.replaceState({}, '', '/login?value=example#test');
  localStorage.setItem(COOKIE_CONSENT_KEY, 'accepted');
  window.gtag = vi.fn();
  trackPageView('/login?value=example');
  expect(window.gtag).toHaveBeenCalledWith(
    'event',
    'page_view',
    expect.objectContaining({
      page_path: '/login',
      page_location: window.location.origin + '/login',
    })
  );
});

it('skips sensitive routes between ordinary page views', () => {
  localStorage.setItem(COOKIE_CONSENT_KEY, 'accepted');
  window.gtag = vi.fn();
  for (const path of [
    '/',
    '/rsvp/private-id',
    '/payment/return?OrderID=private-id',
    '/login',
  ]) {
    window.history.pushState({}, '', path);
    trackPageView(path);
  }
  expect(window.gtag).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(vi.mocked(window.gtag).mock.calls)).not.toContain(
    'private-id'
  );
});
