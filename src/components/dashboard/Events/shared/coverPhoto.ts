import { tr } from '../../../../i18n/tr';

/** Te same warunki co w storage.rules. Pusty tekst oznacza poprawny plik. */
export function coverPhotoError(file: File): string {
  if (!/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/.test(file.type))
    return tr('Wybierz plik graficzny.');
  if (file.size > 10 * 1024 * 1024)
    return tr('Zdjęcie może mieć najwyżej 10 MB.');
  return '';
}

/** Zdjęcie jest przezroczyste do końca wczytywania, a potem płynnie się pojawia (EventCover.scss). */
export const revealPhoto = (event: { currentTarget: HTMLImageElement }) => {
  event.currentTarget.dataset.loaded = '';
};
