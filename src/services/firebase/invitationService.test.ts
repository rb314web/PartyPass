import { getFirebaseFunctions } from '../../config/firebase';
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

it('matches individual results by guest ID even if two guests share an address', async () => {
  vi.useFakeTimers();
  vi.spyOn(EmailService, 'isConfigured').mockReturnValue(true);
  const send = vi
    .spyOn(EmailService, 'sendInvitationEmail')
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('rejected'));
  const result = InvitationService.sendEmailInvitations(
    guests,
    event,
    delivery
  );
  await vi.advanceTimersByTimeAsync(1200);
  expect(await result).toMatchObject({
    sent: 1,
    failed: 1,
    skipped: 1,
    results: [
      { eventGuestId: 'a', status: 'sent' },
      { eventGuestId: 'b', status: 'failed', error: 'rejected' },
      { eventGuestId: 'c', status: 'skipped' },
    ],
  });
  expect(send).toHaveBeenCalledTimes(2);
  expect(getFirebaseFunctions).not.toHaveBeenCalled();
});

it('does not send a failed client batch again through Firebase', async () => {
  vi.spyOn(EmailService, 'isConfigured').mockReturnValue(true);
  vi.spyOn(EmailService, 'sendInvitationEmail').mockRejectedValue(
    new Error('failure')
  );
  const result = await InvitationService.sendEmailInvitations(
    [guests[0]],
    event,
    delivery
  );
  expect(result.failed).toBe(1);
  expect(getFirebaseFunctions).not.toHaveBeenCalled();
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
