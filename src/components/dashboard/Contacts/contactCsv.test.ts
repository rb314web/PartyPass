import { it, expect } from 'vitest';
import { parseContacts, parseTags } from './contactCsv';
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
