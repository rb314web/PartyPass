import React, { useEffect, useMemo, useState } from 'react';
import { divIcon } from 'leaflet';
import { groupLocations, type EventLocation } from './groupLocations';
import { Marker, Popup, useMap, useMapEvent } from 'react-leaflet';
import { Calendar, ChevronRight, MapPin, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Event } from '../../../types';
import { getFromCache, saveToCache } from '../../../utils/geocodeCache';
import StreetMap, { mapMarker } from '../../common/StreetMap/StreetMap';
import './EventsMap.scss';

interface EventsMapProps {
  events: Event[];
  filtered?: boolean;
  className?: string;
}

function EventMarkers({ locations }: { locations: EventLocation[] }) {
  const { t, i18n } = useTranslation();
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvent('zoomend', () => setZoom(map.getZoom()));
  const groups = useMemo(
    () => groupLocations(locations, position => map.project(position, zoom)),
    [locations, map, zoom]
  );
  return (
    <>
      {groups.map(({ members, center }) => {
        const count = members.length;
        const title =
          count === 1
            ? members[0].event.title
            : t('dashboardHome.calendarEvents', { count });
        return (
          <Marker
            key={JSON.stringify(members.map(({ event }) => event.id))}
            position={map.unproject([center.x, center.y], zoom)}
            title={title}
            alt={title}
            icon={
              count === 1
                ? mapMarker
                : divIcon({
                    className: 'events-map__group',
                    html: String(count),
                    iconSize: [40, 40],
                    popupAnchor: [0, -20],
                  })
            }
          >
            <Popup className="events-map__balloon">
              <div className="events-map__places">
                {members.map(({ event }) => (
                  <Link to={`/dashboard/events/${event.id}`} key={event.id}>
                    <strong>{event.title}</strong>
                    <span>
                      <Calendar size={13} aria-hidden />
                      {new Date(event.date).toLocaleString(i18n.language, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <span>
                      <MapPin size={13} aria-hidden />
                      {event.location}
                    </span>
                    <span>
                      <Users size={13} aria-hidden />
                      {t('dashboardHome.guest', { count: event.guestCount })}
                    </span>
                  </Link>
                ))}
              </div>
            </Popup>
          </Marker>
        );
      })}
    </>
  );
}

async function resolveLocations(events: Event[], signal: AbortSignal) {
  const found: EventLocation[] = [];
  let nextRequest = 0;
  for (const event of events) {
    if (signal.aborted) break;
    const address = event.location.trim();
    const { latitude, longitude } = event;
    let point =
      latitude != null && longitude != null
        ? { lat: latitude, lng: longitude }
        : getFromCache(address);

    if (!point) {
      // Only space out network calls. Saved coordinates need no delay.
      const delay = nextRequest - Date.now();
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      if (signal.aborted) break;
      nextRequest = Date.now() + 1500;
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`,
          { signal, referrerPolicy: 'strict-origin' }
        );
        if (!response.ok) continue;
        const [result] = await response.json();
        if (!result) continue;
        point = { lat: parseFloat(result.lat), lng: parseFloat(result.lon) };
        if (Number.isFinite(point.lat) && Number.isFinite(point.lng)) {
          saveToCache(address, point.lat, point.lng);
        }
      } catch {
        continue;
      }
    }
    if (Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) {
      found.push({ event, position: [point.lat, point.lng] });
    }
  }
  return found;
}

export default function EventsMap({
  events,
  filtered = false,
  className = '',
}: EventsMapProps) {
  const { t } = useTranslation();
  const eventsWithLocation = useMemo(
    () => events.filter(event => event.location?.trim()),
    [events]
  );
  const [locations, setLocations] = useState<EventLocation[] | null>(null);

  useEffect(() => {
    if (!eventsWithLocation.length) {
      setLocations(null);
      return;
    }
    const controller = new AbortController();
    setLocations(null);
    resolveLocations(eventsWithLocation, controller.signal).then(result => {
      if (!controller.signal.aborted) setLocations(result);
    });
    return () => controller.abort();
  }, [eventsWithLocation]);

  const addressList = (
    <ul className="events-map__addresses" aria-label={t('map.locations')}>
      {eventsWithLocation.map(event => (
        <li key={event.id}>
          <Link to={`/dashboard/events/${event.id}`}>
            <MapPin size={18} aria-hidden />
            <span>
              <strong>{event.title}</strong>
              {event.location}
            </span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={`events-map ${className}`}>
      {!eventsWithLocation.length ? (
        <div className="events-map__empty">
          <MapPin size={36} aria-hidden />
          <p role="status">
            {t(filtered ? 'map.noEventsInPeriod' : 'map.noLocations')}
          </p>
        </div>
      ) : !locations ? (
        <div className="events-map__loading" role="status">
          <div className="events-map__spinner" />
          <p>{t('dashboardHome.mapLoading')}</p>
        </div>
      ) : !locations.length ? (
        <div className="street-map-fallback events-map__container">
          <span role="status">{t('map.tilesUnavailable')}</span>
          {addressList}
        </div>
      ) : (
        <StreetMap
          className="events-map__container"
          bounds={locations.map(location => location.position)}
          boundsOptions={{
            padding: [50, 50],
            maxZoom: locations.length === 1 ? 12 : 15,
          }}
          fallback={addressList}
        >
          <EventMarkers locations={locations} />
        </StreetMap>
      )}
    </div>
  );
}
