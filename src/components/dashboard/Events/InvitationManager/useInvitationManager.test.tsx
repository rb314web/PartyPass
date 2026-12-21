import { act, renderHook, waitFor } from '@testing-library/react';
import { NewRSVPService } from '../../../../services/firebase/newRSVPService';
import type {
  Event,
  GuestInvitation,
  InvitationSendResult,
} from '../../../../types';
import { useInvitationManager } from './useInvitationManager';

const sms = vi.hoisted(() => vi.fn());
vi.mock('../../../../config/firebase', () => ({
  getFirebaseFunctions: async () => ({}),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: () => sms }));
vi.mock('../../../../services/firebase/newRSVPService', () => ({
  NewRSVPService: {
    generateInvitationsForEvent: vi.fn(),
    sendEmailInvitations: vi.fn(),
  },
}));
vi.mock('../../../../services/firebase/invitationService', () => ({
  InvitationService: {
    getInvitationLogsForEvent: async () => [],
    getLastSentByGuest: () => new Map(),
  },
}));

const event = { id: 'event', title: 'Urodziny' } as Event;
const guests: GuestInvitation[] = ['a', 'b', 'c'].map(id => ({
  eventGuestId: id,
  firstName: id,
  lastName: 'Lis',
  status: 'pending',
  email: id === 'c' ? '' : 'shared@example.test',
  phone: '501234567',
  rsvpToken: 'token-' + id,
  rsvpUrl: 'https://example.test/' + id,
}));
const mixed: InvitationSendResult = {
  sent: 1,
  failed: 1,
  skipped: 1,
  results: [
    { eventGuestId: 'b', status: 'failed', error: 'Błąd' },
    { eventGuestId: 'a', status: 'sent' },
    { eventGuestId: 'c', status: 'skipped' },
  ],
};
const resent: InvitationSendResult = {
  sent: 1,
  failed: 0,
  skipped: 0,
  results: [{ eventGuestId: 'b', status: 'sent' }],
};
const email = vi.mocked(NewRSVPService.sendEmailInvitations);

async function openManager() {
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue(
    guests
  );
  const { result } = renderHook(() => useInvitationManager(event));
  await waitFor(() => expect(result.current.loading).toBe(false));
  return result;
}

afterEach(() => vi.clearAllMocks());

it('retries only failed guest IDs and retains previous sent and skipped outcomes', async () => {
  const vm = await openManager();
  email.mockResolvedValueOnce(mixed).mockResolvedValueOnce(resent);
  await act(async () => {
    await Promise.all([vm.current.send(), vm.current.send()]);
  });
  expect(email).toHaveBeenCalledTimes(1);
  expect(vm.current.issues.map(i => i.guest.firstName)).toEqual(['b', 'c']);
  expect(vm.current.retryCount).toBe(1);
  expect(vm.current.selectedIds).toEqual([]);
  act(() => vm.current.toggleGuest('a'));
  await act(async () => {
    await vm.current.retryFailed();
  });
  expect(email.mock.calls[1][0].map(g => g.eventGuestId)).toEqual(['b']);
  expect(vm.current.sendResult).toMatchObject({
    sent: 2,
    skipped: 1,
    failed: 0,
  });
  expect(vm.current.retryCount).toBe(0);
  expect(vm.current.invitations[1].lastInvitationSentAt).toBeInstanceOf(Date);
});

it('keeps blocked SMS attempts out of retries and sends only the matching RSVP token', async () => {
  const vm = await openManager();
  act(() => vm.current.setMethod('sms'));
  sms
    .mockResolvedValueOnce({
      data: {
        ...mixed,
        skipped: 0,
        failed: 2,
        results: [
          ...mixed.results.slice(0, 2),
          { eventGuestId: 'c', status: 'failed', retryable: false },
        ],
      },
    })
    .mockResolvedValueOnce({ data: resent });
  await act(async () => {
    await vm.current.send();
  });
  expect(vm.current.retryCount).toBe(1);
  await act(async () => {
    await vm.current.retryFailed();
  });
  expect(sms.mock.calls[1][0].recipients).toEqual([
    { eventGuestId: 'b', rsvpToken: 'token-b' },
  ]);
  expect(vm.current.sendResult).toMatchObject({ failed: 1, sent: 2 });
  expect(vm.current.retryCount).toBe(0);
});

it('never offers a blind retry when the delivery result is unknown', async () => {
  const vm = await openManager();
  email.mockRejectedValueOnce(new Error('timeout'));
  await act(async () => {
    await vm.current.send();
  });
  expect(vm.current.sendError).toBe('timeout');
  expect(vm.current.canSend).toBe(false);
  expect(vm.current.retryCount).toBe(0);
});

it.each(['method', 'kind'])(
  'clears partial failures on %s change',
  async change => {
    const vm = await openManager();
    email.mockRejectedValueOnce({ sendResult: mixed });
    await act(async () => {
      await vm.current.send();
    });
    expect(vm.current.retryCount).toBe(1);
    act(() => {
      if (change === 'kind') vm.current.setKind('reminder');
      else vm.current.setMethod('sms');
    });
    expect(vm.current.retryCount).toBe(0);
    expect(vm.current.sendResult).toBeNull();
  }
);

it('does not preselect responses or recipients hidden by another filter', async () => {
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue(
    guests.map((g, i) => ({
      ...g,
      status: i === 0 ? 'accepted' : i === 1 ? 'declined' : 'maybe',
    }))
  );
  const { result } = renderHook(() => useInvitationManager(event));
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.setKind('reminder'));
  expect(result.current.visible).toHaveLength(0);
  expect(result.current.canSend).toBe(false);
  act(() => result.current.setKind('invitation'));
  act(() => result.current.setFilter('all'));
  act(() => result.current.toggleAllVisible());
  expect(result.current.canSend).toBe(true);
  act(() => result.current.setFilter('pending'));
  expect(result.current.selected).toHaveLength(0);
});

it('blocks an open form if the RSVP deadline passes before sending', async () => {
  const { result } = renderHook(() =>
    useInvitationManager({
      ...event,
      date: new Date(Date.now() + 3600000),
      rsvpDeadline: new Date(Date.now() - 1000),
    })
  );
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.canSend).toBe(false);
  await act(async () => {
    await result.current.send();
  });
  expect(email).not.toHaveBeenCalled();
});
