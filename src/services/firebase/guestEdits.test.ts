import { webcrypto } from 'node:crypto';
import { TextEncoder as NodeTextEncoder } from 'node:util';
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
    get: (field: string) => (id === 'guest' ? guest : event)[field],
    data: () =>
      id === 'guest' ? guest : { ...event, date: { toDate: () => new Date() } },
  });
  const update = (id: string, patch: Record<string, number>) => {
    if (id === 'guest') {
      const previous = Number(guest.replyVersion ?? 0);
      Object.assign(guest, patch);
      if ('replyVersion' in patch)
        guest.replyVersion = previous + patch.replyVersion;
    } else
      for (const [field, value] of Object.entries(patch)) event[field] += value;
  };
  return {
    doc: (_db: unknown, _collection: string, id: string) => id,
    getDoc: snapshot,
    collection: vi.fn(),
    query: vi.fn(),
    where: vi.fn(),
    getDocs: async () => ({ docs: [] }),
    updateDoc: update,
    increment: (amount: number) => amount,
    Timestamp: { now: () => ({ toDate: () => new Date() }) },
    runTransaction: (_db: unknown, run: (tx: unknown) => unknown) =>
      run({ get: snapshot, update }),
  };
});

function selection() {
  return {
    id: 'guest',
    eventId: 'event',
    partyVersion: Number(guest.partyVersion ?? 0),
    replyVersion: Number(guest.replyVersion ?? 0),
  };
}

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
  const setStatus = async (
    status: 'maybe' | 'accepted' | 'declined' | 'pending'
  ) => EventGuestService.updateGuestStatus(selection(), status);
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
  await GuestService.updateGuest(await listGuest(), { phone: '501222388' });
  expect(guest).toMatchObject({ phone: '501222388', phoneNumber: '501222388' });
  await GuestService.updateGuest(await listGuest(), { phone: '' });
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
  await EventGuestService.updateGuestStatus(selection(), 'maybe');
  expect(guest.attendingMemberIds).toEqual(['companion']);
  await EventGuestService.updateGuestStatus(selection(), 'pending');
  await EventGuestService.updateGuestStatus(selection(), 'accepted');
  expect(guest).toMatchObject({
    attendingCount: 2,
    attendingMemberIds: ['primary', 'companion'],
  });
  expect(event.acceptedCount).toBe(2);
});

it.each(['replyVersion', 'partyVersion'])(
  'rejects a stale manual decision after %s changes',
  async field => {
    const old = selection();
    guest[field] = 1;
    guest.status = 'pending';
    const before = { ...guest },
      counts = { ...event };
    await expect(
      EventGuestService.updateGuestStatus(old, 'accepted')
    ).rejects.toThrow('Odśwież');
    expect(guest).toEqual(before);
    expect(event).toEqual(counts);
  }
);

it('does not rewrite a matching status or invalidate an open RSVP', async () => {
  const stamp = { toDate: () => new Date(123) };
  Object.assign(guest, {
    replyVersion: 7,
    respondedAt: stamp,
    updatedAt: stamp,
  });
  const before = { ...guest },
    counts = { ...event };
  await EventGuestService.updateGuestStatus(selection(), 'accepted');
  await GuestService.updateGuest(await listGuest(), { status: 'accepted' });
  expect(guest).toEqual(before);
  expect(event).toEqual(counts);
});

it('legacy guest editor checks the version loaded when editing started', async () => {
  const selected = await listGuest();
  guest.replyVersion = 1;
  await expect(
    GuestService.updateGuest(selected, { status: 'declined' })
  ).rejects.toThrow('Odśwież');
  expect(guest.status).toBe('accepted');
});

it('keeps unknown attendance unresolved on manual status changes', async () => {
  delete guest.attendingMemberIds;
  await EventGuestService.updateGuestStatus(selection(), 'maybe');
  expect(guest).toMatchObject({ attendingCount: 1, attendingMemberIds: [] });
  expect(event.maybeCount).toBe(1);
});

it('derives two seats from legacy companion details unless the invitation specifies one', async () => {
  delete guest.invitedSeatCount;
  delete guest.partyMembers;
  guest.plusOneDetails = { lastName: 'Test' };
  const { getInvitedSeatCount } = await import(
    '../../utils/partyInvitationUtils'
  );
  expect(getInvitedSeatCount(await listGuest())).toBe(2);
  guest.invitedSeatCount = 1;
  expect(getInvitedSeatCount(await listGuest())).toBe(1);
});

it('uses either invitation timestamp and flags a missing pair of dates', async () => {
  const stamp = { toDate: () => new Date(9876) };
  delete guest.createdAt;
  guest.invitedAt = stamp;
  expect((await listGuest()).createdAt.getTime()).toBe(9876);
  delete guest.invitedAt;
  guest.createdAt = stamp;
  expect((await listGuest()).invitedAt.getTime()).toBe(9876);
  delete guest.createdAt;
  expect((await listGuest()).missingInvitationDate).toBe(true);
});

it('hides linked companions and flags ambiguous matches without dropping them', async () => {
  const stamp = { toDate: () => new Date(9876) };
  const main = { ...guest, contactId: 'id', invitedAt: stamp };
  const partner = { eventId: 'event', firstName: 'Jan', invitedAt: stamp };
  const load = async (rows: Record<string, unknown>[]) =>
    EventGuestService.fromGuestSnapshot(
      {
        docs: rows.map((row, i) => ({
          id: String(i),
          data: () => row,
          get: (key: string) => row[key],
        })),
      } as unknown as QuerySnapshot,
      new Map([['id', { firstName: 'Ala' }]])
    );
  expect(await load([main, partner])).toHaveLength(1);
  const ambiguous = await load([main, partner, { ...partner }]);
  expect(ambiguous.filter(g => g.ambiguousCompanion)).toHaveLength(2);
  // Use the encoder from the same realm as Node Web Crypto in jsdom.
  vi.stubGlobal('TextEncoder', NodeTextEncoder);
  vi.stubGlobal('crypto', webcrypto);
  event.guestCount = 3;
  const contested = await load([main, partner, { ...partner }]);
  expect(
    contested.filter(g => g.invitationConflict).map(g => g.invitationConflict)
  ).toEqual([
    { mainId: '0', seats: 1, revision: expect.any(String) },
    { mainId: '0', seats: 1, revision: expect.any(String) },
  ]);
  event.guestCount = 4;
  expect(
    (await load([main, partner, { ...partner }])).some(
      g => g.invitationConflict
    )
  ).toBe(false);
  delete event.guestCount;
  vi.unstubAllGlobals();
  for (const change of [
    { checkedInCount: 1 },
    { status: 'accepted' },
    { respondedAt: stamp },
  ]) {
    const updated = await load([main, partner, { ...partner, ...change }]);
    expect(updated.filter(g => g.ambiguousCompanion)).toHaveLength(2);
  }
  expect(await load([{ ...partner, legacyCompanionOf: 'old' }])).toHaveLength(
    0
  );
});

it('rejects stale manual replies and arrivals on a linked row even with matching versions', async () => {
  const previous = selection();
  guest.legacyCompanionOf = 'pair';
  await expect(
    EventGuestService.updateGuestStatus(previous, 'declined')
  ).rejects.toThrow('zaproszenia pary');
  const { saveArrival } = await import(
    '../../components/dashboard/Events/EventDetails/arrivalService'
  );
  expect(await saveArrival('event', 'guest', 0, 1, 0)).toBe(false);
  expect(guest.checkedInCount).toBeUndefined();
  expect(guest.status).toBe('accepted');
  expect(event.acceptedCount).toBe(1);
});

it('derives partner details from the current members and suppresses orphaned legacy fields', async () => {
  guest.plusOneDetails = {
    firstName: 'Stary',
    dietaryRestrictions: 'poprzednia',
  };
  expect((await listGuest()).plusOneDetails).toMatchObject({
    firstName: 'Jan',
    dietaryRestrictions: '',
  });
  delete guest.invitedSeatCount;
  delete guest.partyMembers;
  guest.plusOneType = 'none';
  expect((await listGuest()).plusOneDetails).toBeUndefined();
});
