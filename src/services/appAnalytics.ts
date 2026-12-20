import { getFirebaseAnalytics } from '../config/firebase';
import { initAnalytics } from '../hooks/useAnalytics';
import { hasAnalyticsConsent } from './cookieConsent';
import { isSensitivePath } from '../utils/analyticsPath';

let analyticsEnabled = false;

export function enableAppAnalytics(): void {
  if (analyticsEnabled || !hasAnalyticsConsent() || isSensitivePath(window.location.pathname)) {
    return;
  }

  analyticsEnabled = true;
  initAnalytics();
  void getFirebaseAnalytics();
}
