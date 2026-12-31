import { tr } from '../../../../../i18n/tr';
import React, { Suspense, lazy } from 'react';
import '../../shared/LazyMapFallback.scss';

export interface EventLocationMapProps {
  location: string;
  latitude?: number;
  longitude?: number;
  className?: string;
  themeMode?: 'class' | 'system';
}

const EventLocationMap = lazy(() => import('./EventLocationMap'));

const LazyEventLocationMap: React.FC<EventLocationMapProps> = props => (
  <Suspense
    fallback={
      <div className="lazy-map-fallback" role="status" aria-busy="true">
        {tr('Ładowanie mapy…')}
      </div>
    }
  >
    <EventLocationMap {...props} />
  </Suspense>
);

export default LazyEventLocationMap;
