export function eventZone(zone?: string) {
  try {
    return new Intl.DateTimeFormat('pl', {
      timeZone: zone || 'Europe/Warsaw',
    }).resolvedOptions().timeZone;
  } catch {
    return 'Europe/Warsaw';
  }
}

export function wallTime(date: Date, zone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const f = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return f.year + '-' + f.month + '-' + f.day + 'T' + f.hour + ':' + f.minute;
}

// Check offsets on both sides of a clock change. Preserve the original
// instant on unchanged inputs, including the second occurrence in autumn.
export function fromWallTime(value: string, zone: string, original?: Date) {
  if (original && wallTime(original, zone) === value) return original;
  const target = Date.parse(value + ':00Z');
  if (Number.isFinite(target)) {
    for (const delta of [-86400000, 86400000]) {
      const probe = target + delta;
      const offset =
        Date.parse(wallTime(new Date(probe), zone) + ':00Z') - probe;
      const result = new Date(target - offset);
      if (wallTime(result, zone) === value) return result;
    }
  }
  return new Date(NaN);
}

export function daysUntilEvent(date: Date, zone: string, now = new Date()) {
  const day = (value: Date) => Date.parse(wallTime(value, zone).slice(0, 10));
  return (day(date) - day(now)) / 86400000;
}

export function shiftedWallTime(
  date: Date,
  zone: string,
  days: number,
  months = 0
) {
  const value = new Date(wallTime(date, zone) + ':00Z');
  if (months) {
    const day = value.getUTCDate();
    value.setUTCMonth(value.getUTCMonth() + months + 1, 0);
    value.setUTCDate(Math.min(day, value.getUTCDate()));
  }
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 16);
}
