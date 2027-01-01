import { useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { readEnv } from '../config/env';
import { hasAnalyticsConsent } from '../services/cookieConsent';
import { isSensitivePath } from '../utils/analyticsPath';

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag?: (...args: any[]) => void;
  }
}

const GA_TRACKING_ID =
  readEnv('GA_TRACKING_ID') ||
  readEnv('FIREBASE_MEASUREMENT_ID') ||
  'GA_MEASUREMENT_ID';

let analyticsInitialized = false;

export const getGaTrackingId = () => GA_TRACKING_ID;

export const initAnalytics = () => {
  if (isSensitivePath(window.location.pathname)) return;
  if (analyticsInitialized || !GA_TRACKING_ID || GA_TRACKING_ID === 'GA_MEASUREMENT_ID') {
    return;
  }

  analyticsInitialized = true;

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_TRACKING_ID}`;
  document.head.appendChild(script);

  window.dataLayer = window.dataLayer || [];
  // gtag.js przetwarza tylko obiekt `arguments`, zwykłą tablicę pomija.
  const gtag: (...args: any[]) => void = function () {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  };
  gtag('js', new Date());
  gtag('config', GA_TRACKING_ID, {
    page_title: document.title,
    page_location: window.location.origin + window.location.pathname,
    send_page_view: false,
  });

  window.gtag = gtag;
};

// Track page views
export const trackPageView = (pagePath: string, pageTitle?: string) => {
  if (!hasAnalyticsConsent() || !window.gtag || isSensitivePath(pagePath) ||
      isSensitivePath(window.location.pathname)) {
    return;
  }

  window.gtag('event', 'page_view', {
    page_path: pagePath.split(/[?#]/)[0],
    page_title: pageTitle || document.title,
    page_location: window.location.origin + window.location.pathname,
  });
};

export const trackEvent = (
  eventName: string,
  parameters: Record<string, string | number | boolean> = {}
) => {
  if (isSensitivePath(window.location.pathname)) return;
  if (!hasAnalyticsConsent()) {
    if (process.env.NODE_ENV === 'development') {
      console.debug('[Analytics]', eventName, parameters);
    }
    return;
  }

  if (!window.gtag) {
    if (process.env.NODE_ENV === 'development') {
      console.debug('[Analytics]', eventName, parameters);
    }
    return;
  }

  window.gtag('event', eventName, parameters);
};

// Custom hook for analytics
export const useAnalytics = () => {
  const location = useLocation();

  // Track page views on route changes
  useEffect(() => {
    trackPageView(location.pathname + location.search, document.title);
  }, [location]);

  const trackUserAction = useCallback((action: string, category: string, label?: string, value?: number) => {
    trackEvent('user_action', {
      action,
      category,
      ...(label !== undefined && { label }),
      ...(value !== undefined && { value }),
    });
  }, []);

  const trackButtonClick = useCallback((buttonName: string, page: string) => {
    trackEvent('button_click', {
      button_name: buttonName,
      page,
    });
  }, []);

  const trackFormSubmit = useCallback((formName: string, success: boolean) => {
    trackEvent('form_submit', {
      form_name: formName,
      success,
    });
  }, []);

  const trackError = useCallback((errorType: string, errorMessage: string, errorCode?: string) => {
    trackEvent('error', {
      error_type: errorType,
      error_message: errorMessage,
      ...(errorCode !== undefined && { error_code: errorCode }),
    });
  }, []);

  const trackPerformance = useCallback((metric: string, value: number, unit: string = 'ms') => {
    trackEvent('performance', {
      metric,
      value,
      unit,
    });
  }, []);

  const trackUserEngagement = useCallback((engagementType: string, details?: Record<string, any>) => {
    trackEvent('user_engagement', {
      engagement_type: engagementType,
      ...details,
    });
  }, []);

  return {
    trackUserAction,
    trackButtonClick,
    trackFormSubmit,
    trackError,
    trackPerformance,
    trackUserEngagement,
  };
};

// Performance monitoring
export const initPerformanceMonitoring = () => {
  // Monitor Core Web Vitals
  if ('web-vitals' in window) {
    import('web-vitals').then(({ getCLS, getFID, getFCP, getLCP, getTTFB }) => {
      getCLS((metric: any) => {
        trackEvent('web_vitals', {
          metric: 'CLS',
          value: metric.value,
          rating: metric.rating,
        });
      });

      getFID((metric: any) => {
        trackEvent('web_vitals', {
          metric: 'FID',
          value: metric.value,
          rating: metric.rating,
        });
      });

      getFCP((metric: any) => {
        trackEvent('web_vitals', {
          metric: 'FCP',
          value: metric.value,
          rating: metric.rating,
        });
      });

      getLCP((metric: any) => {
        trackEvent('web_vitals', {
          metric: 'LCP',
          value: metric.value,
          rating: metric.rating,
        });
      });

      getTTFB((metric: any) => {
        trackEvent('web_vitals', {
          metric: 'TTFB',
          value: metric.value,
          rating: metric.rating,
        });
      });
    });
  }

  // Monitor page load performance
  window.addEventListener('load', () => {
    setTimeout(() => {
      const perfData = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      if (perfData) {
        trackEvent('page_load', {
          dom_content_loaded: perfData.domContentLoadedEventEnd - perfData.domContentLoadedEventStart,
          load_complete: perfData.loadEventEnd - perfData.loadEventStart,
          total_time: perfData.loadEventEnd - perfData.fetchStart,
        });
      }
    }, 0);
  });

  // Monitor long tasks
  if ('PerformanceObserver' in window) {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 50) { // Long task > 50ms
          trackEvent('long_task', {
            duration: entry.duration,
            start_time: entry.startTime,
          });
        }
      }
    });

    observer.observe({ entryTypes: ['longtask'] });
  }
};

// Error tracking
export const initErrorTracking = () => {
  // Track unhandled errors
  window.addEventListener('error', (event) => {
    trackEvent('javascript_error', {
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error?.stack,
    });
  });

  // Track unhandled promise rejections
  window.addEventListener('unhandledrejection', (event) => {
    trackEvent('unhandled_promise_rejection', {
      reason: event.reason?.toString(),
      stack: event.reason?.stack,
    });
  });
};
