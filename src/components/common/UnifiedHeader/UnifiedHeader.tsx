import { tr } from '../../../i18n/tr';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { Menu, Search, Sun, Moon } from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import { useHeaderNavLayout } from '../../../hooks/useHeaderNavLayout';
import NavigationLinks, {
  NavigationItem,
  buildLandingNavItems,
} from './components/NavigationLinks/NavigationLinks';
import { trackLandingNavClick } from '../../../services/landingAnalytics';
import { useActiveSection } from '../../../hooks/useActiveSection';
import { scrollToSectionWhenReady } from '../../../utils/scrollToSection';
import { ThemeToggle } from '../ThemeToggle/ThemeToggle';
import LanguageSwitcher from '../LanguageSwitcher/LanguageSwitcher';
import UserMenu from '../UserMenu/UserMenu';
import MobileMenu from './components/MobileMenu/MobileMenu';
import '../LanguageSwitcher/LanguageSwitcher.scss';
import logoImage from '../../../assets/logo/party-pass-logo.svg';
import './UnifiedHeader.scss';

const LogoText: React.FC = () => (
  <span className="logo__text">
    <img src={logoImage} alt="" width="34" height="34" style={{ marginRight: 8 }} />
    <span className="logo__text--primary">{tr('Party')}</span>
    <span className="logo__text--accent">{tr('Pass')}</span>
  </span>
);

export interface UnifiedHeaderProps {
  variant: 'landing' | 'auth' | 'dashboard';
  onMobileToggle?: () => void;
  isMobileOpen?: boolean;
  showSearch?: boolean;
  showNotifications?: boolean;
  showQuickActions?: boolean;
  enableScrollEffects?: boolean;
  trackingEnabled?: boolean;
}

const UnifiedHeader: React.FC<UnifiedHeaderProps> = ({
  variant,
  onMobileToggle,
  isMobileOpen = false,
  showSearch = true,
  showNotifications = false,
  showQuickActions = false,
  enableScrollEffects = true,
  trackingEnabled = true,
}) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();

  const isMarketingHeader = variant === 'landing' || variant === 'auth';

  const {
    containerRef,
    measureLayerRef,
    leftMeasureRef,
    navMeasureRef,
    rightMeasureRef,
    inlineNavRef,
    useCompactNav,
  } = useHeaderNavLayout({
    enabled: isMarketingHeader,
    hasInlineNav: variant === 'landing' || variant === 'auth',
    measureKey: `${i18n.language}:${user?.id ?? 'guest'}:${location.pathname}`,
  });

  // Mobile menu state
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Refs
  const headerRef = useRef<HTMLElement>(null);

  const [isScrolled, setIsScrolled] = useState(false);
  const scrollRafRef = useRef<number>(0);

  const SCROLL_DOWN_THRESHOLD = 28;
  const SCROLL_UP_THRESHOLD = 8;

  const getScrollY = useCallback(() => {
    return (
      window.scrollY ||
      document.documentElement.scrollTop ||
      document.body.scrollTop ||
      0
    );
  }, []);

  // Landing: transparent at top, solid glass background after scroll
  useEffect(() => {
    if (!enableScrollEffects || variant !== 'landing') {
      setIsScrolled(false);
      return;
    }

    const updateScrollState = () => {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = requestAnimationFrame(() => {
        const scrollY = getScrollY();
        setIsScrolled((prev) => {
          if (!prev && scrollY > SCROLL_DOWN_THRESHOLD) return true;
          if (prev && scrollY < SCROLL_UP_THRESHOLD) return false;
          return prev;
        });
      });
    };

    updateScrollState();
    window.addEventListener('scroll', updateScrollState, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateScrollState);
      cancelAnimationFrame(scrollRafRef.current);
    };
  }, [enableScrollEffects, variant, getScrollY]);

  // Zamknij menu po powrocie do pełnej nawigacji (np. resize okna)
  useEffect(() => {
    if (!useCompactNav && isMobileMenuOpen) {
      setIsMobileMenuOpen(false);
    }
  }, [useCompactNav, isMobileMenuOpen]);

  const closeMobileMenu = useCallback(() => setIsMobileMenuOpen(false), []);

  // Handle navigation item click
  const handleNavigationClick = useCallback((item: NavigationItem, placement: 'header' | 'mobile' = 'header') => {
    if (item.href.startsWith('#')) {
      // Anchor link - scroll to section
      if (location.pathname !== '/') {
        navigate('/', { state: { scrollTo: item.href } });
      } else {
        // Czeka na sekcje ładowane lazy zamiast przewijać do skeletonu.
        // Pod menu strona ustawia się od razu; zamykany panel ją odsłania.
        scrollToSectionWhenReady(item.href, {
          behavior: placement === 'mobile' ? 'instant' : 'smooth',
        });
      }
    } else {
      // Regular route
      navigate(item.href);
    }

    if (variant === 'landing') {
      trackLandingNavClick(item.label, item.href, placement);
      return;
    }

    // Analytics tracking
    if (trackingEnabled && window.gtag) {
      window.gtag('event', 'navigation_click', {
        navigation_item: item.label,
        navigation_href: item.href,
        navigation_variant: variant,
      });
    }
  }, [location.pathname, navigate, trackingEnabled, variant]);

  // Handle search click
  const handleSearchClick = useCallback(() => {
    navigate('/dashboard/search');
    if (trackingEnabled && window.gtag) {
      window.gtag('event', 'header_search_click', {
        variant: variant,
      });
    }
  }, [navigate, trackingEnabled, variant]);

  // Get greeting message
  const getGreeting = () => {
    if (!user?.firstName) return tr('Witaj');

    const hour = new Date().getHours();
    const timeOfDay = hour < 18 ? tr('Dzień dobry') : tr('Dobry wieczór');

    return `${timeOfDay}, ${user.firstName}`;
  };

  // Get greeting icon
  const getGreetingIcon = useCallback(() => {
    const hour = new Date().getHours();
    return hour < 18 ? <Sun size={20} /> : <Moon size={20} />;
  }, []);

  const isLoginPage = location.pathname === '/login';
  const isRegisterPage = location.pathname === '/register';

  const landingHeaderNavItems = useMemo(
    () => buildLandingNavItems(t, 'header'),
    [t]
  );
  const landingFullNavItems = useMemo(
    () => buildLandingNavItems(t, 'full'),
    [t]
  );
  const landingSectionIds = useMemo(
    () => landingFullNavItems.map((item) => item.href.replace(/^#/, '')),
    [landingFullNavItems]
  );
  const activeLandingId = useActiveSection(
    landingSectionIds,
    variant === 'landing' && location.pathname === '/'
  );
  const activeLandingHref = activeLandingId ? `#${activeLandingId}` : null;

  const navigateToAuth = useCallback(
    (path: '/login' | '/register') => {
      if (location.pathname === path) return;
      navigate(path);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [location.pathname, navigate]
  );

  const handleLogoClick = useCallback((behavior: ScrollBehavior = 'smooth') => {
    if (location.pathname === '/') {
      if (location.hash) {
        navigate('/', { replace: true });
      }
      window.scrollTo({ top: 0, behavior });
      return;
    }

    navigate('/');
  }, [location.hash, location.pathname, navigate]);

  // Render auth buttons
  const renderAuthButtons = () => (
    <div className="unified-header__nav-auth">
      <button
        type="button"
        className={`pp-btn pp-btn--sm ${
          isLoginPage
            ? 'unified-header__auth-tab unified-header__auth-tab--active'
            : 'pp-btn--secondary'
        }`}
        onClick={() => navigateToAuth('/login')}
        aria-current={isLoginPage ? 'page' : undefined}
      >
        {t('auth.login')}
      </button>
      <button
        type="button"
        className={`pp-btn pp-btn--sm ${
          isRegisterPage
            ? 'unified-header__auth-tab unified-header__auth-tab--active'
            : 'pp-btn--primary'
        }`}
        onClick={() => navigateToAuth('/register')}
        aria-current={isRegisterPage ? 'page' : undefined}
      >
        {t('auth.joinUs')}
      </button>
    </div>
  );

  const renderLandingAuthActions = () => (
    <div className="unified-header__landing-auth">
      <button
        type="button"
        className="unified-header__login-link"
        onClick={() => navigateToAuth('/login')}
        aria-current={isLoginPage ? 'page' : undefined}
      >
        {t('auth.login')}
      </button>
      <button
        type="button"
        className="pp-btn pp-btn--sm pp-btn--primary"
        onClick={() => navigateToAuth('/register')}
        aria-current={isRegisterPage ? 'page' : undefined}
      >
        {t('landing.startFreeLong')}
      </button>
    </div>
  );

  // Render greeting section
  const renderGreetingSection = () => (
    <div className="unified-header__greeting-section">
      <div className="unified-header__greeting-icon">
        {getGreetingIcon()}
      </div>
      <span className="unified-header__greeting-text">
        {getGreeting()}
      </span>
    </div>
  );

  // Render user menu for logged in users
  const renderUserMenu = () =>
    user && <UserMenu user={user} onLogout={logout} />;

  // Render right section
  const renderRightSection = () => (
    <div className="unified-header__right">
      {variant === 'dashboard' && showSearch && (
        <button
          className="unified-header__search-btn"
          onClick={handleSearchClick}
          aria-label={tr('Szukaj wydarzeń, gości...')}
          title={tr('Szukaj wydarzeń, gości...')}
        >
          <Search size={20} />
        </button>
      )}
      {(variant === 'landing' || variant === 'auth') && !useCompactNav && (
        <LanguageSwitcher
          compact
          className="unified-header__language-switcher"
        />
      )}
      {(variant === 'dashboard' ||
        ((variant === 'landing' || variant === 'auth') && !useCompactNav)) && (
        <ThemeToggle />
      )}
      {isMarketingHeader && !user && !useCompactNav && renderLandingAuthActions()}
      {isMarketingHeader && user && !useCompactNav && renderUserMenu()}
      {isMarketingHeader && useCompactNav && (
        <button
          className="unified-header__mobile-menu-toggle"
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          aria-label={t('header.mobileMenu.open')}
          aria-haspopup="dialog"
          aria-expanded={isMobileMenuOpen}
          aria-controls="mobile-menu"
        >
          <Menu size={24} />
        </button>
      )}
    </div>
  );

  return (
    <>
      <header
        ref={headerRef}
        className={[
          'unified-header',
          `unified-header--${variant}`,
          variant === 'landing' &&
            enableScrollEffects &&
            (isScrolled ? 'unified-header--scrolled' : 'unified-header--at-top'),
          isMarketingHeader && useCompactNav && 'unified-header--compact-nav',
        ]
          .filter(Boolean)
          .join(' ')}
        role="banner"
      >
        <div className="unified-header__container" ref={containerRef}>
          {/* Left Section - Logo */}
          {variant !== 'dashboard' && (
            <div className="unified-header__left">
              <div className="unified-header__logo">
                {/* Link, nie <h1>: jedyny <h1> na stronie należy do treści (np. hero). */}
                <a
                  href="/"
                  className="logo"
                  aria-label={t('nav.homeAria')}
                  onClick={(event) => {
                    event.preventDefault();
                    handleLogoClick();
                  }}
                >
                  <LogoText />
                </a>
              </div>
            </div>
          )}
          
          {/* Dashboard Logo - zawsze renderuj, CSS kontroluje widoczność */}
          {variant === 'dashboard' && (
            <div className="unified-header__left unified-header__left--dashboard-mobile">
              <div className="unified-header__logo">
                <LogoText />
              </div>
            </div>
          )}

          {/* Center Section - Navigation or Greeting */}
          <div className="unified-header__nav" ref={inlineNavRef}>
            {(variant === 'landing' || variant === 'auth') && (
              <NavigationLinks
                onItemClick={handleNavigationClick}
                items={landingHeaderNavItems}
                activeHref={activeLandingHref}
                showDescriptions={false}
                showIcons={false}
              />
            )}
            {variant === 'dashboard' && !/^\/dashboard\/?$/.test(location.pathname) && renderGreetingSection()}
          </div>

          {/* Right Section */}
          {renderRightSection()}
        </div>

        {isMarketingHeader && (
          <div
            ref={measureLayerRef}
            className="unified-header__layout-measure"
            aria-hidden="true"
          >
            <div ref={leftMeasureRef} className="unified-header__left">
              <div className="unified-header__logo">
                <span className="logo">
                  <LogoText />
                </span>
              </div>
            </div>
            {(variant === 'landing' || variant === 'auth') && (
              <div ref={navMeasureRef} className="unified-header__nav-measure">
                <NavigationLinks
                  onItemClick={() => undefined}
                  items={landingHeaderNavItems}
                  showDescriptions={false}
                  showIcons={false}
                />
              </div>
            )}
            <div ref={rightMeasureRef} className="unified-header__right unified-header__right--measure">
              <LanguageSwitcher
                compact
                className="unified-header__language-switcher"
              />
              <ThemeToggle />
              {isMarketingHeader ? (
                !user ? renderLandingAuthActions() : renderUserMenu()
              ) : (
                !user ? renderAuthButtons() : renderUserMenu()
              )}
            </div>
          </div>
        )}
      </header>

      {isMarketingHeader && useCompactNav && (
        <MobileMenu
          open={isMobileMenuOpen}
          onClose={closeMobileMenu}
          items={landingFullNavItems}
          activeHref={activeLandingHref}
          user={user}
          logo={<LogoText />}
          onItemClick={item => handleNavigationClick(item, 'mobile')}
          onHome={() => handleLogoClick('instant')}
          onNavigate={path =>
            path === '/dashboard' ? navigate(path) : navigateToAuth(path)
          }
          onLogout={logout}
        />
      )}
    </>
  );
};

export default UnifiedHeader;