import {
  DASHBOARD_CONTENT_REVEAL_MS,
  dashboardMotionStyle,
} from '../../../constants/dashboardMotion';
import { prefersReducedMotion } from '../../../constants/languageMotion';
import React, { useDeferredValue, useLayoutEffect, useRef } from 'react';
import { useLocation, Location } from 'react-router-dom';
import './PageTransition.scss';

interface PageTransitionProps {
  children: (location: Location) => React.ReactNode;
  location?: Location;
}

const PageTransition: React.FC<PageTransitionProps> = ({
  children,
  location: locationProp,
}) => {
  const routerLocation = useLocation();
  const currentLocation = locationProp ?? routerLocation;
  // Zachowaj poprzedni widok, dopóki Suspense czeka na moduł nowej trasy.
  const displayLocation = useDeferredValue(currentLocation);
  const pending = currentLocation.pathname !== displayLocation.pathname;
  const rootRef = useRef<HTMLDivElement>(null);
  const shownPath = useRef(displayLocation.pathname);

  useLayoutEffect(() => {
    const scroller = rootRef.current?.parentElement;
    if (scroller) scroller.scrollTop = 0;
    if (shownPath.current === displayLocation.pathname) return;
    shownPath.current = displayLocation.pathname;
    if (prefersReducedMotion()) return;
    // Jedno krótkie wejście dla każdego widoku, bez ponownego montowania.
    rootRef.current?.animate?.(
      [
        { opacity: 0, translate: '0 6px' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: DASHBOARD_CONTENT_REVEAL_MS, easing: 'ease-out' }
    );
  }, [displayLocation.pathname]);

  return (
    <div
      ref={rootRef}
      style={dashboardMotionStyle}
      className="page-transition"
      aria-busy={pending}
      inert={pending}
      data-route={displayLocation.pathname}
    >
      {children(displayLocation)}
    </div>
  );
};

export default PageTransition;
