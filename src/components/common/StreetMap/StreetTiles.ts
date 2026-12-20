import {
  TileLayer,
  type Coords,
  type DoneCallback,
  type TileEvent,
} from 'leaflet';

export class StreetTiles extends TileLayer {
  private pending = new WeakMap<HTMLElement, AbortController>();

  constructor() {
    super('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    });

    const cancel = ({ tile }: TileEvent) => this.pending.get(tile)?.abort();
    this.on({ tileunload: cancel, tileabort: cancel });
  }

  protected createTile(coords: Coords, done: DoneCallback) {
    const tile = document.createElement('img');
    tile.alt = '';
    const controller = new AbortController();
    this.pending.set(tile, controller);
    const { signal } = controller;
    const url = this.getTileUrl(coords);

    // OSM can return a decodable image with HTTP 403. Check the response
    // before handing pixels to Leaflet, preserving the browser's HTTP cache.
    const load = async () => {
      const response = await fetch(url, {
        signal,
        // Identify the site to OSM without sharing paths or RSVP tokens.
        referrerPolicy: 'strict-origin',
        credentials: 'omit',
      });
      if (!response.ok) throw new Error(`Map tile HTTP ${response.status}`);
      const blob = await response.blob();
      if (signal.aborted) return;
      const src = URL.createObjectURL(blob);
      try {
        tile.src = src;
        await tile.decode();
      } finally {
        URL.revokeObjectURL(src);
      }
    };

    load().then(
      () => {
        if (!signal.aborted) done(undefined, tile);
      },
      error => {
        if (!signal.aborted) done(error, tile);
      }
    );
    return tile;
  }
}
