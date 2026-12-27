import {
  daysUntilEvent,
  shiftedWallTime,
  wallTime,
  fromWallTime,
} from './eventWallTime';

it('keeps Warsaw time across browsers and handles daylight saving transitions', () => {
  const zone = 'Europe/Warsaw';
  const date = new Date('2027-01-15T17:00:00Z');
  expect(wallTime(date, zone)).toBe('2027-01-15T18:00');
  expect(wallTime(date, 'America/New_York')).toBe('2027-01-15T12:00');
  expect(fromWallTime('2027-07-15T18:00', zone).toISOString()).toBe(
    '2027-07-15T16:00:00.000Z'
  );
  expect(fromWallTime('2027-03-28T02:30', zone).getTime()).toBeNaN();
  const second = new Date('2027-10-31T01:30:45Z');
  expect(fromWallTime('2027-10-31T02:30', zone, second)).toBe(second);
  expect(fromWallTime('2027-10-31T02:30', zone).toISOString()).toBe(
    '2027-10-31T00:30:00.000Z'
  );
});

it('keeps the calendar day near midnight and local time when copying over DST', () => {
  const zone = 'Europe/Warsaw';
  const date = new Date('2027-03-26T23:30:00Z');
  expect(daysUntilEvent(date, zone, new Date('2027-03-26T22:30:00Z'))).toBe(1);
  expect(shiftedWallTime(date, zone, 7)).toBe('2027-04-03T00:30');
  expect(fromWallTime(shiftedWallTime(date, zone, 7), zone).toISOString()).toBe(
    '2027-04-02T22:30:00.000Z'
  );
  expect(shiftedWallTime(new Date('2027-01-31T12:00Z'), zone, 0, 1)).toBe(
    '2027-02-28T13:00'
  );
});
