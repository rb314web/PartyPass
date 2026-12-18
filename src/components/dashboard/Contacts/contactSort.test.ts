import { expect, it } from 'vitest';
import { createContactComparator } from './contactSort';

const contacts = [
  {
    firstName: 'Anna',
    lastName: 'Żak',
    email: 'b@example.org',
    phone: '123 456 789',
  },
  {
    firstName: 'Łukasz',
    lastName: 'Zając',
    email: 'a@example.org',
    phone: '222-123-123',
  },
];

it.each(['firstName-asc', 'lastName-desc', 'email-desc', 'phone-asc'])(
  'sorts by %s',
  sort => {
    const compare = createContactComparator(sort);
    expect(compare(contacts[0], contacts[1])).toBeLessThan(0);
    expect(compare(contacts[1], contacts[0])).toBeGreaterThan(0);
  }
);

it.each(['phone-asc', 'phone-desc'])(
  'keeps missing numbers last for %s',
  sort => {
    expect(
      createContactComparator(sort)({ ...contacts[0], phone: '' }, contacts[1])
    ).toBeGreaterThan(0);
  }
);
