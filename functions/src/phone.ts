export function normalizePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const number = value.replace(/[\s().-]/g, '').replace(/^00/, '+');
  if (/^[1-9]\d{8}$/.test(number)) return '+48' + number;
  return /^\+[1-9]\d{7,14}$/.test(number) ? number : null;
}

// Only for guests without a linked contact. A cleared field alongside an
// older number is a conflict, not permission to use the older number.
export function standalonePhone(row: {
  phone?: unknown;
  phoneNumber?: unknown;
}): string | null {
  const clean = (value: unknown) =>
    typeof value === 'string' ? value.trim() : '';
  const phone = clean(row.phone);
  const legacy = clean(row.phoneNumber);
  if (row.phone === undefined) return legacy;
  if (row.phoneNumber === undefined || phone === legacy) return phone;
  const normalized = normalizePhone(phone);
  return normalized && normalized === normalizePhone(legacy) ? phone : null;
}
