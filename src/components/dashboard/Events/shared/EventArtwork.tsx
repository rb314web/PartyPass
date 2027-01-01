import React from 'react';
import { resolveEventCover } from '../../../../constants/eventCovers';
import type { Event } from '../../../../types';
import { revealPhoto } from './coverPhoto';
import './EventCover.scss';

interface EventArtworkProps {
  event: Pick<Event, 'id' | 'coverPattern' | 'imageUrl' | 'coverSource'>;
  className: string;
}

export default function EventArtwork({ event, className }: EventArtworkProps) {
  return (
    <div
      className={`event-cover ${className}`}
      data-pattern={resolveEventCover(event.id, event.coverPattern)}
      aria-hidden="true"
    >
      {event.coverSource !== 'pattern' && event.imageUrl && (
        <img
          key={event.imageUrl}
          src={event.imageUrl}
          alt=""
          loading="lazy"
          onLoad={revealPhoto}
          onError={e => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
    </div>
  );
}
