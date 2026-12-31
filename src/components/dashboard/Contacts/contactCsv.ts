import { validateContact } from './contactValidation';
import { tr } from '../../../i18n/tr';

// Excel zapisuje polskie pliki CSV w Windows-1250, a nie w UTF-8.
export function decodeCsv(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1250').decode(bytes);
  }
}

export async function parseContacts(text: string) {
  const { parse } = await import('csv-parse/browser/esm/sync');
  let rows: string[][];
  try {
    rows = parse(text, {
    bom: true,
    relax_column_count: true,
    skip_empty_lines: true,
    trim: true,
    delimiter: text.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',',
    });
  } catch {
    throw new Error(tr('Nie udało się odczytać pliku CSV. Sprawdź cudzysłowy.'));
  }
  if (rows.length < 2) throw new Error(tr('Plik nie zawiera kontaktów.'));
  const keys = rows[0].map(key =>
    key
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
  );
  return rows.slice(1).map((cells, i) => {
    const row: Record<string, string> = {};
    keys.forEach((key, index) => {
      row[key] = (cells[index] ?? '').replace(/^'(?='|\s*[=+@-])/, '');
    });
    return {
      rowNumber: i + 2,
      // Nadmiarowe kolumny oznaczają zwykle przecinek w środku pola bez cudzysłowu.
      uneven: cells.slice(keys.length).some(Boolean),
      firstName: (row.firstname || row['first name'] || row.imie || '').trim(),
      lastName: (row.lastname || row['last name'] || row.nazwisko || '').trim(),
      email: (row.email || row['e-mail'] || '').trim().toLowerCase(),
      phone: row.phone || row.telefon || row.tel || '',
      dietaryRestrictions: row.dietary || row.dieta || row.preferencje || '',
      notes: row.notes || row.notatki || '',
      tags: row.tags || row.tagi || '',
    };
  });
}
export function parseTags(value: string): string[] {
  const tags = value.startsWith('[') ? JSON.parse(value) : value.split(/[|,;]/);
  if (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string'))
    throw new Error(tr('Niepoprawne tagi.'));
  return tags.map(tag => tag.trim()).filter(Boolean);
}

export async function previewCsv(
  text: string,
  existing: string[],
  limit: number
) {
  const rows = await parseContacts(text);
  const emails = new Set(existing.map(email => email.trim().toLowerCase()));
  let available = limit - existing.length;
  return rows.map(({ rowNumber, uneven, tags, ...row }) => {
    const data = { ...row, tags: [] as string[] };
    let error = '';
    try {
      data.tags = parseTags(tags);
      error = uneven
        ? tr('Za dużo kolumn w wierszu. Sprawdź przecinki i średniki.')
        : validateContact(data);
    } catch {
      error = tr('Sprawdź format tagów.');
    }
    if (!error && emails.has(row.email)) error = tr('Duplikat adresu e-mail');
    if (!error && available <= 0) error = tr('Limit kontaktów w planie');
    if (!error) {
      available--;
      emails.add(row.email);
    }
    return { rowNumber, data, error };
  });
}
