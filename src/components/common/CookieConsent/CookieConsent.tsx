import React, { useEffect, useState } from 'react';
import { useTranslation, Trans } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import {
  getCookieConsent,
  setCookieConsent,
  subscribeToCookieConsent,
  type CookieConsentChoice,
} from '../../../services/cookieConsent';
import { enableAppAnalytics } from '../../../services/appAnalytics';
import './CookieConsent.scss';

const CookieConsent: React.FC<{ inline?: boolean }> = ({ inline = false }) => {
  const { pathname } = useLocation();
  const inlinePage = /^\/(login|register|forgot-password|rsvp\/[^/]+)\/?$/i.test(pathname);
  if (inline !== inlinePage) return null;
  return <ConsentBanner inline={inline} />;
};

const ConsentBanner: React.FC<{ inline: boolean }> = ({ inline }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [visible, setVisible] = useState(() => getCookieConsent() === null);

  useEffect(() => {
    if (hasAnalyticsConsentOnMount()) {
      enableAppAnalytics();
    }

    return subscribeToCookieConsent((choice) => {
      if (choice === 'accepted') {
        enableAppAnalytics();
      }
      setVisible(false);
    });
  }, [pathname]);

  const handleChoice = (choice: CookieConsentChoice) => {
    setCookieConsent(choice);
    setVisible(false);
  };

  if (!visible) {
    return null;
  }

  return (
    <div
      // Pasek informacyjny, nie okno modalne (nie blokuje strony ani nie przejmuje
      // fokusu) — więc region z nazwą, a nie role="dialog".
      className={inline ? "cookie-consent cookie-consent--inline" : "cookie-consent"}
      role="region"
      aria-labelledby="cookie-consent-title"
      aria-describedby="cookie-consent-desc"
    >
      <div className="cookie-consent__panel">
        <div className="cookie-consent__copy">
          <p id="cookie-consent-title" className="cookie-consent__title">
            {t('cookieConsent.title')}
          </p>
          <p id="cookie-consent-desc" className="cookie-consent__text">
            <Trans
              i18nKey="cookieConsent.description"
              components={{
                privacy: <Link to="/privacy" className="cookie-consent__link" />,
                rodo: <Link to="/rodo" className="cookie-consent__link" />,
              }}
            />
          </p>
        </div>
        <div className="cookie-consent__actions">
          <button
            type="button"
            className="cookie-consent__btn cookie-consent__btn--secondary"
            onClick={() => handleChoice('rejected')}
          >
            {t('cookieConsent.reject')}
          </button>
          <button
            type="button"
            className="cookie-consent__btn cookie-consent__btn--primary"
            onClick={() => handleChoice('accepted')}
          >
            {t('cookieConsent.accept')}
          </button>
        </div>
      </div>
    </div>
  );
};

function hasAnalyticsConsentOnMount(): boolean {
  return getCookieConsent() === 'accepted';
}

export default CookieConsent;
