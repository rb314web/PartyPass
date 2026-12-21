import React, { Suspense } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import UnifiedHeader from '../../common/UnifiedHeader/UnifiedHeader';
import CookieConsent from '../../common/CookieConsent/CookieConsent';
import Footer from '../../common/Footer/Footer';
import './AuthCanvas.scss';

const AuthShell: React.FC = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const page =
    pathname === '/register'
      ? 'register'
      : pathname === '/forgot-password'
        ? 'forgot'
        : 'login';

  return (
    <div className="gate">
      <UnifiedHeader variant="auth" />
      <main id="main-content" className="gate__main" tabIndex={-1}>
        <div className="gate__layout gate__layout--split">
          <aside className="gate__intro">
            <div className="gate__pass" aria-hidden="true">
              <div className="gate__ticket">
                <img src="/favicon.svg" width="48" height="48" alt="" />
                <strong>
                  Party<span>Pass</span>
                </strong>
                <div className="gate__barcode" />
              </div>
            </div>
            <div className="gate__intro-top">
              <p className="gate__intro-kicker">
                <Sparkles size={16} aria-hidden="true" />
                {t(`auth.showcase.${page}.eyebrow`)}
              </p>
              <h2 className="gate__intro-title">
                {t(`auth.showcase.${page}.title`)}
              </h2>
              <p className="gate__intro-copy">
                {t(`auth.showcase.${page}.subtitle`)}
              </p>
            </div>
          </aside>
          <section className="gate__sheet">
            <Suspense
              fallback={
                <div className="gate__swap-fallback" aria-hidden="true" />
              }
            >
              <div key={page} className="gate__swap">
                <Outlet />
              </div>
            </Suspense>
          </section>
        </div>
      </main>
      <CookieConsent inline />
      <Footer variant="landing" />
    </div>
  );
};
export default AuthShell;
