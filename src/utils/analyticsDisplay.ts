import { tr, trCount } from '../i18n/tr';
const CATEGORY_LABELS: Record<string, string> = {
  other: 'Inne',
  birthday: 'Urodziny',
  wedding: 'Ślub',
  corporate: 'Firmowe',
  party: 'Impreza',
  conference: 'Konferencja',
  meeting: 'Spotkanie',
  celebration: 'Uroczystość',
};

const LOCATION_NOISE =
  /^(gmina|powiat|województwo|wojewodztwo|Polska|Poland|Polska\s*\d*)$/i;

export function formatPolishCount(
  count: number,
  forms: [string, string, string]
): string {
  return trCount(count, [
    `{{count}} ${forms[0]}`,
    `{{count}} ${forms[1]}`,
    `{{count}} ${forms[2]}`,
  ]);
}

export function formatDurationHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return '—';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${Math.round(hours)} h`;
  const days = Math.round(hours / 24);
  if (days < 14) return tr('{{count}} dni', { count: days });
  const weeks = Math.round(days / 7);
  return tr('~{{weeks}} tyg.', { weeks });
}

export function formatEventCategory(category: string): string {
  const trimmed = category.trim();
  if (!trimmed) return tr('Inne');

  const mapped = CATEGORY_LABELS[trimmed.toLowerCase()];
  if (mapped) return tr(mapped);

  if (trimmed.toLowerCase() === 'inne') return tr('Inne');

  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function shortenLocationLabel(
  location: string,
  maxLength = 42
): { short: string; full: string } {
  const full = location.trim();
  if (!full || full === 'Brak lokalizacji') {
    const missing = tr('Brak lokalizacji');
    return { short: missing, full: missing };
  }

  const parts = full
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  const meaningful = parts.filter(
    part => !LOCATION_NOISE.test(part) && !/^\d{2}-\d{3}$/.test(part)
  );

  let short =
    meaningful.length >= 2
      ? `${meaningful[0]}, ${meaningful[1]}`
      : meaningful[0] || parts[0] || full;

  if (short.length > maxLength) {
    short = `${short.slice(0, maxLength - 1).trimEnd()}…`;
  }

  return { short, full };
}
