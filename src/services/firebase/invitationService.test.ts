import type { Event, GuestInvitation, InvitationDelivery } from '../../types';
import EmailService from '../emailService';
import { InvitationService } from './invitationService';

vi.mock('../../config/firebase', () => ({
  auth: {},
  getFirebaseFunctions: vi.fn(),
}));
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
