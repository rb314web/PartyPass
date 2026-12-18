import { it, expect } from 'vitest';
import type { Contact, Event } from '../../../types';
import { planInvitations } from './invitationPlan';
import { previewCsv } from './contactCsv';

it('counts only new invitations and checks both seat limits', () => {
  const contacts = [{ id: 'a' }, { id: 'b' }] as Contact[];
  const event = {
    id: 'e',
    guestCount: 2,
    maxGuests: 4,
    allowPlusOne: false,
  } as Event;
  const history = new Map([['a', [event]]]);
  expect(planInvitations(contacts, event, history, 'couple', 2)).toMatchObject({
    needed: 2,
    skipped: 1,
    problem: '',
    guests: [contacts[1]],
  });
  expect(
    planInvitations(contacts, event, history, 'couple', 1).problem
  ).toBeTruthy();
  expect(
    planInvitations(contacts, event, history, 'individual_with_companion', 2)
      .problem
  ).toBeTruthy();
  expect(
    planInvitations(contacts, event, undefined, 'couple', 5).problem
  ).toBeTruthy();
});
it('does not spend import quota on invalid or duplicate rows', async () => {
  const rows = await previewCsv(
    'Imię;Nazwisko;Email\nA;B;a@b@x.pl\nA;B;A@X.PL\nA;B;b@x.pl\nA;B;B@x.pl\nA;B;c@x.pl',
    ['a@x.pl'],
    2
  );
  expect(rows.map(r => !r.error)).toEqual([false, false, true, false, false]);
  expect(rows[3].error).toMatch(/Duplikat/);
  expect(rows[4].error).toMatch(/Limit/);
});
