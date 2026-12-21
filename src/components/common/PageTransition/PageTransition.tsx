import { dashboardMotionStyle } from '../../../constants/dashboardMotion';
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

  useLayoutEffect(() => {
    const scroller = rootRef.current?.parentElement;
    if (scroller) scroller.scrollTop = 0;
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
