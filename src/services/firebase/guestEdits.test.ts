import type { QuerySnapshot } from 'firebase/firestore';
import { EventGuestService } from './eventGuestService';
import { GuestService } from './guestService';

const { guest, event } = vi.hoisted(() => ({
  guest: {} as Record<string, unknown>,
  event: {} as Record<string, number>,
}));

vi.mock('../../config/firebase', () => ({
  auth: { currentUser: { uid: 'owner' } },
}));
vi.mock('../../config/firestore', () => ({ db: {} }));
vi.mock('./analyticsService', () => ({ AnalyticsService: {} }));
vi.mock('./eventCommand', () => ({ refreshDashboard: vi.fn() }));
vi.mock('firebase/firestore', () => {
  const snapshot = async (id: string) => ({
    exists: () => true,
    data: () =>
      id === 'guest' ? guest : { ...event, date: { toDate: () => new Date() } },
  });
  const update = (id: string, patch: Record<string, number>) => {
    if (id === 'guest') Object.assign(guest, patch);
    else
      for (const [field, value] of Object.entries(patch)) event[field] += value;
  };
  return {
    doc: (_db: unknown, _collection: string, id: string) => id,
    getDoc: snapshot,
    updateDoc: update,
    increment: (amount: number) => amount,
    Timestamp: { now: () => ({ toDate: () => new Date() }) },
    runTransaction: (_db: unknown, run: (tx: unknown) => unknown) =>
      run({ get: snapshot, update }),
  };
});

beforeEach(() => {
  Object.keys(guest).forEach(key => delete guest[key]);
  Object.assign(guest, {
    eventId: 'event',
    userId: 'owner',
    firstName: 'Ala',
    lastName: 'Test',
    invitedAt: { toDate: () => new Date() },
    createdAt: { toDate: () => new Date() },
    invitedSeatCount: 2,
    status: 'accepted',
    attendingCount: 1,
    partyMembers: [
      { id: 'a', firstName: 'Ala' },
      { id: 'b', firstName: 'Jan' },
    ],
    attendingMemberIds: ['b'],
  });
  Object.assign(event, {
    acceptedCount: 1,
    declinedCount: 1,
    pendingCount: 0,
    maybeCount: 0,
  });
});

it('keeps actual members, counters and response date consistent after manual changes', async () => {
  const setStatus = (status: 'maybe' | 'accepted' | 'declined' | 'pending') =>
    EventGuestService.updateGuestStatus('event', 'guest', status);
  await setStatus('maybe');
  expect(guest.attendingMemberIds).toEqual(['b']);
  expect(event.maybeCount).toBe(1);
  await setStatus('pending');
  expect(guest).toMatchObject({
    attendingCount: 0,
    attendingMemberIds: [],
    respondedAt: null,
  });
  expect(event).toMatchObject({
    pendingCount: 2,
    acceptedCount: 0,
    declinedCount: 0,
    maybeCount: 0,
  });
  await setStatus('accepted');
  expect(guest).toMatchObject({
    attendingCount: 2,
    attendingMemberIds: ['a', 'b'],
  });
  expect(event.acceptedCount).toBe(2);
  await setStatus('declined');
  expect(guest).toMatchObject({ attendingCount: 0, attendingMemberIds: [] });
  expect(event).toMatchObject({ declinedCount: 2, acceptedCount: 0 });
});

async function listGuest() {
  const snapshot = {
    docs: [
      { id: 'guest', data: () => guest, get: (key: string) => guest[key] },
    ],
  } as unknown as QuerySnapshot;
  return (await EventGuestService.fromGuestSnapshot(snapshot, new Map()))[0];
}

it('uses legacy numbers, detects conflicts and writes both fields on change or removal', async () => {
  guest.phoneNumber = '501.222.333';
  expect((await listGuest()).contact.phone).toBe('501.222.333');
  guest.phone = '+48501222333';
  expect((await listGuest()).phoneConflict).toBe(false);
  guest.phoneNumber = '';
  expect(await listGuest()).toMatchObject({
    phoneConflict: true,
    phone: undefined,
    contact: { phone: undefined },
  });
  await EventGuestService.confirmGuestPhone('event', 'guest', '501222399');
  expect(guest).toMatchObject({ phone: '501222399', phoneNumber: '501222399' });
  expect((await listGuest()).contact.phone).toBe('501222399');
  await expect(
    EventGuestService.confirmGuestPhone('event', 'guest', '501222333')
  ).rejects.toThrow('Odśwież');
  await GuestService.updateGuest('guest', { phone: '501222388' });
  expect(guest).toMatchObject({ phone: '501222388', phoneNumber: '501222388' });
  await GuestService.updateGuest('guest', { phone: '' });
  expect(guest).toMatchObject({ phone: '', phoneNumber: '' });
});

it('only resolves a conflicting standalone phone in its original event', async () => {
  Object.assign(guest, { phone: '501222333', phoneNumber: '501222399' });
  await expect(
    EventGuestService.confirmGuestPhone('other', 'guest', '')
  ).rejects.toThrow();
  await expect(
    EventGuestService.confirmGuestPhone('event', 'guest', 'abc')
  ).rejects.toThrow();
  guest.contactId = 'c';
  await expect(
    EventGuestService.confirmGuestPhone('event', 'guest', '')
  ).rejects.toThrow();
  delete guest.contactId;
  await EventGuestService.confirmGuestPhone('event', 'guest', '');
  expect(guest).toMatchObject({ phone: '', phoneNumber: '' });
});

it('keeps the attending partner of a legacy invitation without a partyMembers list', async () => {
  delete guest.partyMembers;
  delete guest.invitedSeatCount;
  Object.assign(guest, {
    contactId: 'owner-contact',
    plusOneType: 'withoutDetails',
    attendingMemberIds: ['companion'],
  });
  await EventGuestService.updateGuestStatus('event', 'guest', 'maybe');
  expect(guest.attendingMemberIds).toEqual(['companion']);
  await EventGuestService.updateGuestStatus('event', 'guest', 'pending');
  await EventGuestService.updateGuestStatus('event', 'guest', 'accepted');
  expect(guest).toMatchObject({
    attendingCount: 2,
    attendingMemberIds: ['primary', 'companion'],
  });
  expect(event.acceptedCount).toBe(2);
});
