import type { Event, GuestInvitation, InvitationDelivery } from '../../types';
import { sendEmailVerification } from 'firebase/auth';
import { auth } from '../../config/firebase';
import EmailService from '../emailService';
import { InvitationService } from './invitationService';

vi.mock('../../config/firebase', () => ({
  auth: {},
  getFirebaseFunctions: vi.fn(),
}));
vi.mock('firebase/auth', () => ({ sendEmailVerification: vi.fn() }));
vi.mock('../../config/firestore', () => ({ db: {} }));
const sendCloud = vi.hoisted(() => vi.fn());
vi.mock('firebase/functions', () => ({ httpsCallable: () => sendCloud }));

const guests = ['a', 'b', 'c'].map(id => ({
  eventGuestId: id,
  email: id === 'c' ? '' : 'shared@example.test',
})) as GuestInvitation[];
const event = { id: 'e', date: new Date() } as Event;
const delivery: InvitationDelivery = {
  method: 'email',
  recipients: guests.map(g => g.email),
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('sends QR preference once via the logged server path even with local EmailJS configured', async () => {
  vi.spyOn(EmailService, 'isConfigured').mockReturnValue(true);
  sendCloud.mockRejectedValueOnce(new Error('timeout'));
  await expect(
    InvitationService.sendEmailInvitations([guests[0]], event, {
      ...delivery,
      includeQR: true,
    })
  ).rejects.toThrow('timeout');
  expect(sendCloud).toHaveBeenCalledTimes(1);
  expect(sendCloud.mock.calls[0][0].includeQR).toBe(true);
});

it('keeps cloud failures and locally skipped recipients in one result', async () => {
  vi.spyOn(EmailService, 'isConfigured').mockReturnValue(false);
  sendCloud.mockResolvedValueOnce({
    data: {
      sent: 0,
      failed: 1,
      skipped: 0,
      results: [{ eventGuestId: 'a', status: 'failed' }],
    },
  });
  const result = await InvitationService.sendEmailInvitations(
    [guests[0], guests[2]],
    event,
    delivery
  );
  expect(sendCloud).toHaveBeenCalledTimes(1);
  expect(sendCloud.mock.calls[0][0].invitations).toHaveLength(1);
  expect(result).toMatchObject({
    sent: 0,
    failed: 1,
    skipped: 1,
    results: [
      { eventGuestId: 'a', status: 'failed' },
      { eventGuestId: 'c', status: 'skipped' },
    ],
  });
});

it('retains the latest successful send even beyond 50 history entries', () => {
  const rows = Array.from({ length: 51 }, (_, i) => ({
    eventGuestId: String(i),
    sentAt: new Date(100 - i),
    status: 'sent' as const,
    channel: 'sms' as const,
  }));
  const logs = [
    ...rows,
    { ...rows[0], sentAt: new Date(0) },
  ] as import('../../types').InvitationLogEntry[];
  const latest = InvitationService.getLastSentByGuest(logs);
  expect(latest.size).toBe(51);
  expect(latest.get('0')).toEqual(new Date(100));
});

it('keeps accepted recipients and limits retries to unstarted batches', async () => {
  const people = Array.from({ length: 100 }, (_, i) => ({
    ...guests[0],
    eventGuestId: String(i),
  }));
  sendCloud.mockResolvedValueOnce({
    data: {
      results: people
        .slice(0, 10)
        .map(p => ({ eventGuestId: p.eventGuestId, status: 'sent' })),
    },
  });
  const lost = { code: 'functions/unavailable' };
  sendCloud.mockRejectedValueOnce(lost).mockRejectedValueOnce(lost);
  const onBatchStart = vi.fn();
  const result = await InvitationService.sendEmailInvitations(people, event, {
    ...delivery,
    onBatchStart,
  });
  expect(onBatchStart.mock.calls).toEqual([
    [people.slice(0, 10).map(person => person.eventGuestId)],
    [people.slice(10, 20).map(person => person.eventGuestId)],
  ]);
  expect(sendCloud).toHaveBeenCalledTimes(3);
  expect(sendCloud.mock.calls[1][0]).toEqual(sendCloud.mock.calls[2][0]);
  expect(result.sent).toBe(10);
  expect(result.failed).toBe(90);
  expect(
    result.results
      .filter(item => item.notStarted)
      .map(item => item.eventGuestId)
  ).toEqual(people.slice(20).map(person => person.eventGuestId));
  expect(result.results.filter(item => item.retryable === false)).toHaveLength(
    10
  );
  expect(
    result.results.filter(
      item => item.status === 'failed' && item.retryable !== false
    )
  ).toHaveLength(80);
});

it('splits a hundred addresses into ten calls under one dispatch id', async () => {
  const people = Array.from({ length: 100 }, (_, i) => ({
    ...guests[0],
    eventGuestId: String(i),
  }));
  sendCloud.mockImplementation(
    async ({ invitations }: { invitations: GuestInvitation[] }) => ({
      data: {
        results: invitations.map(({ eventGuestId }) => ({
          eventGuestId,
          status: 'sent',
        })),
      },
    })
  );
  const result = await InvitationService.sendEmailInvitations(
    people,
    event,
    delivery
  );
  expect(result.sent).toBe(100);
  expect(sendCloud).toHaveBeenCalledTimes(10);
  expect(new Set(sendCloud.mock.calls.map(([r]) => r.dispatchId)).size).toBe(1);
  sendCloud.mockReset();
});

describe('organizer email verification', () => {
  const user = (emailVerified: boolean) => ({
    email: 'owner@example.test',
    emailVerified,
    getIdTokenResult: async () => ({ claims: { email_verified: false } }),
    reload: vi.fn(),
    getIdToken: vi.fn(),
  });
  const signIn = (value?: ReturnType<typeof user>) =>
    Object.assign(auth, { currentUser: value });
  afterEach(() => signIn());

  it('sends a new link and no invitations when the address is unverified', async () => {
    signIn(user(false));
    vi.mocked(sendEmailVerification).mockResolvedValueOnce();
    await expect(
      InvitationService.sendEmailInvitations([guests[0]], event, delivery)
    ).rejects.toThrow('owner@example.test');
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
    expect(sendCloud).not.toHaveBeenCalled();
  });

  it('refreshes a stale token after verification', async () => {
    const verified = user(true);
    signIn(verified);
    sendCloud.mockResolvedValueOnce({ data: { results: [] } });
    await InvitationService.sendEmailInvitations([guests[0]], event, delivery);
    expect(verified.getIdToken).toHaveBeenCalledWith(true);
    expect(sendEmailVerification).not.toHaveBeenCalled();
    expect(sendCloud).toHaveBeenCalledTimes(1);
  });
});
