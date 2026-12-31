import { it, expect } from 'vitest';
import { decodeCsv, parseContacts, parseTags, previewCsv } from './contactCsv';
import type { Contact } from '../../../types';
it('imports quotes, multiline notes, phone numbers and tags', async () => {
  const contact: Contact = {
    id: 'a',
    userId: 'b',
    createdAt: new Date(),
    firstName: 'Łukasz',
    lastName: 'Żak',
    email: 'a@example.org',
    phone: '+48 555',
    dietaryRestrictions: 'bez "mleka", jaj',
    notes: 'jeden\ndwa',
    tags: ['a,b', 'znajomi'],
  };
  const [row] = await parseContacts(
    'firstname,lastname,email,phone,dietary,notes,tags\r\nŁukasz,Żak,a@example.org,+48 555,"bez ""mleka"", jaj","jeden\ndwa","[""a,b"",""znajomi""]"'
  );
  expect(row.dietaryRestrictions).toBe(contact.dietaryRestrictions);
  expect(row.notes).toBe(contact.notes);
  expect(row.phone).toBe(contact.phone);
  expect(parseTags(row.tags)).toEqual(contact.tags);
});
it('supports Polish headers and semicolons', async () => {
  expect(
    (await parseContacts('Imię;Nazwisko;E-mail\nAla;Kot;A@B.PL'))[0]
  ).toMatchObject({ firstName: 'Ala', lastName: 'Kot', email: 'a@b.pl' });
});
it('rejects broken files', async () => {
  await expect(parseContacts('a,b\n"unfinished')).rejects.toThrow();
});
it('reads Polish letters saved by Excel in Windows-1250', () => {
  // „Żółć”
  expect(decodeCsv(new Uint8Array([0xaf, 0xf3, 0xb3, 0xe6]))).toBe('Żółć');
  expect(decodeCsv(new TextEncoder().encode('Żółć'))).toBe('Żółć');
});
it('reports uneven rows one by one and keeps the correct ones', async () => {
  const rows = await previewCsv(
    'imie,nazwisko,email,telefon\nAla,Kot,a@b.pl\nJan,Lis,j@b.pl,500600700,bez mleka',
    [],
    10
  );
  expect(rows.map(row => row.error)).toEqual([
    '',
    'Za dużo kolumn w wierszu. Sprawdź przecinki i średniki.',
  ]);
});
