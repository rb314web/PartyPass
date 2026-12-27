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
    generateQRCode: vi.fn(),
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

afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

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
    { eventGuestId: 'b', rsvpToken: 'token-b', expectedPhone: '+48501234567' },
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

it('restores only unstarted recipients after closing a running send', async () => {
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue(
    guests
  );
  const { result: first, unmount } = renderHook(() =>
    useInvitationManager(event)
  );
  await waitFor(() => expect(first.current.loading).toBe(false));
  let finish!: (value: InvitationSendResult) => void;
  email.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    })
  );
  act(() => {
    void first.current.send();
  });
  const id = email.mock.calls[0][2].dispatchId;
  email.mock.calls[0][2].onBatchStart!(['a', 'b']);
  unmount();
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue([
    { ...guests[0], manualEmail: { invitation: { id: id!, status: 'sent' } } },
    // The second submitted guest has no server marker yet.
    guests[1],
    { ...guests[2], email: 'third@example.test' },
    { ...guests[0], eventGuestId: 'not-in-original-batch' },
  ]);
  const { result: next } = renderHook(() => useInvitationManager(event));
  await waitFor(() => expect(next.current.loading).toBe(false));
  expect(next.current.selectedIds).toEqual(['c']);
  email.mockResolvedValueOnce(resent);
  await act(async () => {
    await next.current.send();
    finish(mixed);
  });
  expect(email.mock.calls[1][2].dispatchId).toBe(id);
  expect(email.mock.calls[1][0].map(g => g.eventGuestId)).toEqual(['c']);
});

it('does not automatically include old sends and generates QR only for preview', async () => {
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue([
    { ...guests[0], lastInvitationSentAt: new Date() },
    guests[1],
  ]);
  const qr = vi
    .mocked(NewRSVPService.generateQRCode)
    .mockResolvedValue('data:image/png;base64,test');
  const { result: vm } = renderHook(() => useInvitationManager(event));
  await waitFor(() => expect(vm.current.loading).toBe(false));
  expect(vm.current.selectedIds).toEqual(['b']);
  expect(qr).not.toHaveBeenCalled();
  await act(async () => {
    await vm.current.setPreviewToken('token-b');
  });
  expect(vm.current.previewGuest?.qrCode).toContain('data:image');
  await act(async () => {
    await vm.current.setPreviewToken('token-b');
  });
  expect(qr).toHaveBeenCalledTimes(1);
});

it('requires confirmation before explicitly resending a delivered invitation', async () => {
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue([
    {
      ...guests[0],
      manualEmail: { invitation: { id: 'old', status: 'sent' } },
    },
  ]);
  const { result } = renderHook(() => useInvitationManager(event));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.selectedIds).toEqual([]);
  act(() => result.current.toggleGuest('a'));
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  try {
    await act(async () => {
      await result.current.send();
    });
    expect(email).not.toHaveBeenCalled();
    email.mockResolvedValueOnce(mixed);
    await act(async () => {
      await result.current.send();
    });
    expect(email).toHaveBeenCalledTimes(1);
  } finally {
    confirm.mockRestore();
  }
});

it('resumes only unstarted mail after a partial result and retains unknown outcomes', async () => {
  const people = Array.from({ length: 26 }, (_, index) => ({
    ...guests[0],
    eventGuestId: 'g' + index,
  }));
  const generate = vi.mocked(NewRSVPService.generateInvitationsForEvent);
  generate.mockResolvedValue(people);
  const open = async () => {
    const { result, unmount } = renderHook(() => useInvitationManager(event));
    await waitFor(() => expect(result.current.loading).toBe(false));
    return { result, unmount };
  };
  const first = await open();
  act(() => first.result.current.toggleGuest('g25'));
  email.mockResolvedValueOnce({
    sent: 10,
    failed: 15,
    skipped: 0,
    results: people.slice(0, 25).map(({ eventGuestId }, i) => ({
      eventGuestId,
      status: i < 10 ? 'sent' : 'failed',
      ...(i >= 20 ? { notStarted: true } : i >= 10 ? { retryable: false } : {}),
    })),
  });
  await act(async () => {
    await first.result.current.send();
  });
  expect(first.result.current.retryCount).toBe(5);
  const dispatchId = email.mock.calls[0][2].dispatchId!;
  first.unmount();
  generate.mockResolvedValue(
    people.map((guest, i) =>
      i >= 10
        ? guest
        : {
            ...guest,
            manualEmail: { invitation: { id: dispatchId, status: 'sent' } },
          }
    )
  );
  const second = await open();
  const remaining = people.slice(20, 25).map(g => g.eventGuestId);
  expect(second.result.current.resume).toBe(true);
  expect(second.result.current.selectedIds).toEqual(remaining);
  act(() => second.result.current.setKind('reminder'));
  act(() => second.result.current.setKind('invitation'));
  expect(second.result.current.selectedIds).toEqual(remaining);
  email.mockResolvedValueOnce({
    sent: 5,
    failed: 0,
    skipped: 0,
    results: remaining.map(eventGuestId => ({ eventGuestId, status: 'sent' })),
  });
  await act(async () => {
    await second.result.current.send();
  });
  expect(email.mock.calls[1][0].map(g => g.eventGuestId)).toEqual(remaining);
  expect(email.mock.calls[1][2].dispatchId).toBe(dispatchId);
  second.unmount();
  const third = await open();
  expect(third.result.current.selectedIds).toEqual([]);
  act(() => third.result.current.toggleGuest('g12'));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    await act(async () => {
      await third.result.current.send();
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(email).toHaveBeenCalledTimes(2);
  } finally {
    confirm.mockRestore();
  }
});

it('skips pending email locks on bulk and individual selection without blocking SMS', async () => {
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue([
    {
      ...guests[0],
      manualEmail: { invitation: { id: 'ongoing', status: 'pending' } },
    },
    guests[1],
  ]);
  const { result } = renderHook(() => useInvitationManager(event));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.allVisibleSelected).toBe(true);
  act(() => result.current.toggleAllVisible());
  expect(result.current.canSend).toBe(false);
  act(() => result.current.toggleGuest('a'));
  expect(result.current.selectedIds).toEqual([]);
  act(() => result.current.toggleAllVisible());
  expect(result.current.selectedIds).toEqual(['b']);
  act(() => result.current.setMethod('sms'));
  act(() => result.current.toggleAllVisible());
  expect(result.current.selectedIds).toEqual(['a', 'b']);
  act(() => result.current.setMethod('email'));
  expect(result.current.selectedIds).toEqual(['b']);
  expect(result.current.canSend).toBe(true);
  email.mockResolvedValueOnce(resent);
  await act(async () => {
    await result.current.send();
  });
  expect(email.mock.calls[0][0].map(g => g.eventGuestId)).toEqual(['b']);
});

it('only submits selected SMS numbers that were visible and usable', async () => {
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue([
    { ...guests[0], phone: '501.222.333' },
    { ...guests[1], phone: '' },
    { ...guests[2], phone: '123' },
  ]);
  const { result } = renderHook(() => useInvitationManager(event));
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => result.current.setMethod('sms'));
  expect(result.current.selectedIds).toEqual(['a']);
  expect(result.current.phoneCount).toBe(1);
  act(() => result.current.toggleAllVisible());
  act(() => result.current.toggleGuest('b'));
  act(() => result.current.toggleGuest('c'));
  expect(result.current.canSend).toBe(false);
  act(() => result.current.toggleAllVisible());
  sms.mockResolvedValueOnce({
    data: {
      sent: 1,
      failed: 0,
      skipped: 0,
      results: [{ eventGuestId: 'a', status: 'sent' }],
    },
  });
  await act(async () => {
    await result.current.send();
  });
  expect(sms.mock.calls[0][0].recipients).toEqual([
    { eventGuestId: 'a', rsvpToken: 'token-a', expectedPhone: '+48501222333' },
  ]);
});

it.each(['A', 'B'])(
  'keeps unstarted recipients separate when panel %s finishes first',
  async first => {
    const people = Array.from({ length: 26 }, (_, index) => ({
      ...guests[0],
      eventGuestId: 'g' + index,
    }));
    const ids = people.map(g => g.eventGuestId);
    const generate = vi.mocked(NewRSVPService.generateInvitationsForEvent);
    generate.mockResolvedValue(people);
    const open = async () => {
      const { result, unmount } = renderHook(() => useInvitationManager(event));
      await waitFor(() => expect(result.current.loading).toBe(false));
      return { result, unmount };
    };
    const a = await open();
    const b = await open();
    act(() => a.result.current.toggleGuest('g25'));
    act(() => b.result.current.toggleAllVisible());
    act(() => b.result.current.toggleGuest('g25'));

    let finishA!: () => void;
    let finishB!: () => void;
    const waitA = new Promise<void>(resolve => {
      finishA = resolve;
    });
    const waitB = new Promise<void>(resolve => {
      finishB = resolve;
    });
    email
      .mockImplementationOnce(async (_, __, delivery) => {
        delivery.onBatchStart!(ids.slice(0, 10));
        await waitA;
        delivery.onBatchStart!(ids.slice(10, 20));
        return {
          sent: 10,
          failed: 15,
          skipped: 0,
          results: ids.slice(0, 25).map((eventGuestId, i) => ({
            eventGuestId,
            status: i < 10 ? ('sent' as const) : ('failed' as const),
            ...(i >= 20
              ? { notStarted: true }
              : i >= 10
                ? { retryable: false }
                : {}),
          })),
        };
      })
      .mockImplementationOnce(async (_, __, delivery) => {
        delivery.onBatchStart!(['g25']);
        await waitB;
        return {
          sent: 1,
          failed: 0,
          skipped: 0,
          results: [{ eventGuestId: 'g25', status: 'sent' }],
        };
      });
    let sendA: Promise<void> | undefined;
    let sendB: Promise<void> | undefined;
    act(() => {
      sendA = a.result.current.send();
    });
    act(() => {
      sendB = b.result.current.send();
    });
    expect(email.mock.calls.map(([batch]) => batch.length)).toEqual([25, 1]);
    await act(async () => {
      if (first === 'A') {
        finishA();
        await sendA;
        finishB();
        await sendB;
      } else {
        finishB();
        await sendB;
        finishA();
        await sendA;
      }
    });
    expect(a.result.current.retryCount).toBe(5);
    a.unmount();
    b.unmount();
    generate.mockResolvedValue(
      people.map((guest, i) =>
        i < 10 || i === 25
          ? {
              ...guest,
              manualEmail: { invitation: { id: 'sent', status: 'sent' } },
            }
          : guest
      )
    );
    const next = await open();
    expect(next.result.current.selectedIds).toEqual(ids.slice(20, 25));
    expect(next.result.current.resume).toBe(true);
  }
);
