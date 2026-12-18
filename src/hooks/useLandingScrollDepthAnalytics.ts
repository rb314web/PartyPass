import { useEffect, useRef } from 'react';
import {
  trackLandingScrollDepth,
  type LandingScrollDepth,
} from '../services/landingAnalytics';

const SCROLL_DEPTH_MARKS: LandingScrollDepth[] = [25, 50, 75, 100];

function getScrollDepthPercent(): number {
  const scrollableHeight =
    document.documentElement.scrollHeight - document.documentElement.clientHeight;

  if (scrollableHeight <= 0) {
    return 100;
  }

  const scrollTop = window.scrollY || document.documentElement.scrollTop;
  return Math.min(100, Math.round((scrollTop / scrollableHeight) * 100));
}

/** Tracks first crossing of 25%, 50%, 75% and 100% scroll depth on the landing page. */
export function useLandingScrollDepthAnalytics() {
  const seenRef = useRef(new Set<LandingScrollDepth>());

  useEffect(() => {
    const handleScroll = () => {
      const currentDepth = getScrollDepthPercent();

      SCROLL_DEPTH_MARKS.forEach((mark) => {
        if (currentDepth >= mark && !seenRef.current.has(mark)) {
          seenRef.current.add(mark);
          trackLandingScrollDepth(mark);
        }
      });
    };

    // Pierwszy odczyt (np. po odświeżeniu w połowie strony) dopiero w wolnej chwili:
    // `scrollHeight` zaraz po montowaniu wymuszał dodatkowe pełne przeliczenie układu
    // w trakcie startu strony. Dla analityki kilkaset ms opóźnienia nie ma znaczenia.
    const cancelInitial =
      typeof window.requestIdleCallback === 'function'
        ? (() => {
            const id = window.requestIdleCallback(handleScroll, { timeout: 2000 });
            return () => window.cancelIdleCallback(id);
          })()
        : (() => {
            const id = window.setTimeout(handleScroll, 1000);
            return () => window.clearTimeout(id);
          })();

    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      cancelInitial();
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);
}
