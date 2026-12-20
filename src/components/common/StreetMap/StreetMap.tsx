import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, useMap, type MapContainerProps } from 'react-leaflet';
import { MapPinOff, RefreshCw } from 'lucide-react';
import { icon } from 'leaflet';
import marker from 'leaflet/dist/images/marker-icon.png';
import markerRetina from 'leaflet/dist/images/marker-icon-2x.png';
import shadow from 'leaflet/dist/images/marker-shadow.png';
import 'leaflet/dist/leaflet.css';
import '../../../styles/leaflet-overrides.css';
import { StreetTiles } from './StreetTiles';
import './StreetMap.scss';

export const mapMarker = icon({
  iconUrl: marker,
  iconRetinaUrl: markerRetina,
  shadowUrl: shadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

function Tiles({ onUnavailable }: { onUnavailable: () => void }) {
  const map = useMap();
  useEffect(() => {
    const layer = new StreetTiles();
    let loaded = 0;
    let failed = 0;
    layer.on({
      loading() {
        loaded = failed = 0;
      },
      tileload() {
        loaded++;
      },
      tileerror() {
        failed++;
      },
      load() {
        // A single missing tile should not hide a usable map.
        if (failed && !loaded) onUnavailable();
      },
    });
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [map, onUnavailable]);
  return null;
}

export default function StreetMap({
  fallback,
  children,
  ...props
}: MapContainerProps & { fallback?: React.ReactNode }) {
  const { t } = useTranslation();
  const [unavailable, setUnavailable] = useState(false);
  const onUnavailable = useCallback(() => setUnavailable(true), []);

  if (unavailable) {
    return (
      <div
        className={`street-map-fallback ${props.className ?? ''}`}
        style={props.style}
      >
        <div className="street-map-fallback__notice">
          <span role="status">
            <MapPinOff size={18} aria-hidden />
            {t('map.tilesUnavailable')}
          </span>
          <button type="button" onClick={() => setUnavailable(false)}>
            <RefreshCw size={15} aria-hidden />
            {t('map.retry')}
          </button>
        </div>
        {fallback}
      </div>
    );
  }

  return (
    <MapContainer {...props}>
      <Tiles onUnavailable={onUnavailable} />
      {children}
    </MapContainer>
  );
}
