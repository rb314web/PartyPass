export const classicCovers = [
  ['violet', 'Fioletowa fala'],
  ['coral', 'Koral'],
  ['lagoon', 'Laguna'],
  ['cobalt', 'Kobalt'],
  ['garden', 'Ogród'],
  ['pink', 'Malina'],
  ['confetti', 'Konfetti'],
  ['stars', 'Nocne niebo'],
  ['petals', 'Kwiaty'],
  ['disco', 'Disco'],
  ['gold', 'Złota gala'],
  ['peaks', 'Góry'],
] as const;

export const occasionCovers = [
  ['occasion-wedding', 'Ślub i wesele'],
  ['occasion-birthday', 'Urodziny'],
  ['occasion-eighteen', 'Osiemnastka'],
  ['occasion-communion', 'Pierwsza komunia'],
  ['occasion-baby', 'Baby shower'],
  ['occasion-graduation', 'Absolutorium'],
  ['occasion-garden-party', 'Garden party'],
  ['occasion-music', 'Impreza DJ'],
  ['occasion-business', 'Konferencja'],
  ['occasion-halloween', 'Halloween'],
  ['occasion-christmas', 'Wigilia'],
  ['occasion-newyear', 'Sylwester'],
] as const;

export const eventCovers = [...classicCovers, ...occasionCovers] as const;

export type EventCover = (typeof eventCovers)[number][0];

// Preserve the original six automatic designs for events created before the picker.
export function resolveEventCover(id: string, cover?: EventCover): EventCover {
  if (cover && eventCovers.some(([key]) => key === cover)) return cover;
  const hash = Array.from(id).reduce(
    (value, char) => (Math.imul(value, 31) + char.charCodeAt(0)) >>> 0,
    0
  );
  return classicCovers[hash % 6][0];
}
