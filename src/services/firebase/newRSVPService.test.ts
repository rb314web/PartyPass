import { getDoc, getDocs } from 'firebase/firestore';
import { NewRSVPService } from './newRSVPService';
import { EventGuestService } from './eventGuestService';

vi.mock('../../config/firebase', () => ({}));
vi.mock('../../config/firestore', () => ({ db: {} }));
vi.mock('./invitationService', () => ({ InvitationService: {} }));
vi.mock('./eventGuestService', () => ({
  EventGuestService: { getEventGuests: vi.fn() },
}));
vi.mock('firebase/firestore', async importOriginal => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn(),
  collection: vi.fn(),
  where: vi.fn(),
  query: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
}));

it('reads links and deadline once and reuses the latest valid invitation per guest', async () => {
  const deadline = new Date(Date.now() + 86400000);
  const event = { date: deadline };
  vi.mocked(getDoc).mockResolvedValue({
    data: () => event,
  } as unknown as Awaited<ReturnType<typeof getDoc>>);
  const token = (
    id: string,
    guestId: string,
    created: number,
    expired = false
  ) => ({
    id,
    data: () => ({
      guestId,
      eventId: 'event',
      token: id,
      isUsed: true,
      createdAt: new Date(created),
      expiresAt: expired ? new Date(0) : deadline,
    }),
  });
  const docs = [
    token('newest', 'a', 2),
    token('previous', 'a', 1),
    token('expired', 'b', 3, true),
  ];
  vi.mocked(getDocs).mockResolvedValue({ docs } as unknown as Awaited<
    ReturnType<typeof getDocs>
  >);
  vi.mocked(EventGuestService.getEventGuests).mockResolvedValue(
    ['a', 'b', 'c'].map(id => ({ id })) as Awaited<
      ReturnType<typeof EventGuestService.getEventGuests>
    >
  );
  const generate = vi
    .spyOn(NewRSVPService, 'generateRSVPToken')
    .mockImplementation(async (id, eventId) => ({
      id,
      eventGuestId: id,
      eventId,
      token: 'new-' + id,
      createdAt: new Date(),
      isUsed: false,
    }));
  vi.spyOn(NewRSVPService, 'generateQRCode').mockResolvedValue('qr');
  const result = await NewRSVPService.generateInvitationsForEvent('event');
  expect(NewRSVPService.generateQRCode).not.toHaveBeenCalled();
  expect(result.map(item => item.rsvpToken)).toEqual([
    'newest',
    'new-b',
    'new-c',
  ]);
  expect(getDoc).toHaveBeenCalledTimes(1);
  expect(getDocs).toHaveBeenCalledTimes(1);
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate).toHaveBeenCalledWith('b', 'event', deadline);
});

it('never creates already expired tokens', async () => {
  vi.restoreAllMocks();
  vi.mocked(getDoc).mockResolvedValue({
    data: () => ({
      date: new Date(Date.now() + 60000),
      rsvpDeadline: new Date(0),
    }),
  } as unknown as Awaited<ReturnType<typeof getDoc>>);
  await expect(NewRSVPService.generateRSVPToken('g', 'e')).rejects.toThrow(
    'Termin RSVP'
  );
});

it('rejects a completed invitation even when its date is in the future', async () => {
  vi.mocked(getDoc).mockResolvedValueOnce({
    data: () => ({ status: 'completed', date: new Date(Date.now() + 86400000) }),
  } as unknown as Awaited<ReturnType<typeof getDoc>>);
  await expect(NewRSVPService.getRSVPLinkAndQR('guest', 'event')).rejects.toThrow(
    'Wydarzenie nie jest dostępne.'
  );
});
