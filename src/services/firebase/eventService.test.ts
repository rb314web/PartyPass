import { EventService, summarizeEvents } from './eventService';
import { eventCommand } from './eventCommand';
import { getDocs } from 'firebase/firestore';
import { NewRSVPService } from './newRSVPService';
import type { Event, GuestInvitation } from '../../types';

vi.mock('../../config/firebase', () => ({ auth: {} }));
vi.mock('../../config/firestore', () => ({ db: {} }));
vi.mock('./analyticsService', () => ({
  AnalyticsService: { trackMetric: vi.fn() },
}));
vi.mock('firebase/firestore', () => ({
  getDocs: vi.fn(),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
}));
vi.mock('./eventCommand', () => ({
  eventCommand: vi.fn(),
  refreshDashboard: vi.fn(),
}));
vi.mock('../notificationService', () => ({ notificationService: {} }));
vi.mock('../searchService', () => ({ default: { clearCache: vi.fn() } }));
vi.mock('./newRSVPService', () => ({
  NewRSVPService: {
    generateInvitationsForEvent: vi.fn(),
    sendEmailInvitations: vi.fn(),
  },
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('counts all booked seats for the plan and active seats for RSVP', () => {
  const base = {
    date: new Date(),
    createdAt: new Date(),
    guestCount: 2,
    acceptedCount: 1,
    pendingCount: 1,
    declinedCount: 0,
  };
  const events = ['active', 'completed', 'cancelled'].map(
    status => ({ ...base, status }) as Event
  );
  expect(summarizeEvents(events)).toMatchObject({
    totalEvents: 3,
    totalGuests: 6,
    responseRate: 50,
    pendingGuests: 1,
  });
  expect(summarizeEvents([])).toMatchObject({
    totalEvents: 0,
    totalGuests: 0,
    responseRate: 0,
  });
});

it('propagates read failures to the dashboard and chart', async () => {
  vi.mocked(getDocs).mockRejectedValue(new Error('offline'));
  await expect(EventService.getEventStats('owner')).rejects.toThrow('offline');
  await expect(EventService.getEventChartData('owner')).rejects.toThrow(
    'offline'
  );
});

it('sends email only for the requested and successfully saved copy', async () => {
  const opts = {
    title: 'Kopia',
    date: new Date(),
    includeGuests: true,
    guestAction: 'invite' as const,
  };
  const duplicate = () =>
    EventService.duplicateEvent('original', 'owner', opts);
  vi.mocked(eventCommand)
    .mockRejectedValueOnce(new Error('limit'))
    .mockResolvedValue({ id: 'copy', seats: 2 });
  await expect(duplicate()).rejects.toThrow('limit');
  await EventService.duplicateEvent('original', 'owner', {
    ...opts,
    guestAction: 'copy',
  });
  expect(NewRSVPService.generateInvitationsForEvent).not.toHaveBeenCalled();
  vi.spyOn(EventService, 'getEventById').mockResolvedValue({
    id: 'copy',
  } as Event);
  vi.mocked(NewRSVPService.generateInvitationsForEvent).mockResolvedValue([
    { eventGuestId: 'invite' } as GuestInvitation,
  ]);
  vi.mocked(NewRSVPService.sendEmailInvitations).mockResolvedValueOnce({
    sent: 1,
    failed: 0,
    skipped: 0,
    results: [],
  });
  expect(await duplicate()).toEqual({ id: 'copy' });
  expect(NewRSVPService.generateInvitationsForEvent).toHaveBeenCalledWith(
    'copy'
  );
  expect(NewRSVPService.sendEmailInvitations).toHaveBeenCalledTimes(1);
  vi.mocked(NewRSVPService.sendEmailInvitations).mockRejectedValueOnce(
    new Error('offline')
  );
  expect(await duplicate()).toMatchObject({
    id: 'copy',
    warning: expect.any(String),
  });
});

it('uses the server delay without sending the local clock or writing a second activity', async () => {
  vi.mocked(eventCommand).mockResolvedValueOnce({
    id: 'event',
    retryAfterMs: 12000,
  });
  const notify = vi.spyOn(EventService, 'createActivityWithNotification');
  await expect(EventService.completeIfPast('event', 'owner')).resolves.toBe(
    12000
  );
  expect(eventCommand).toHaveBeenCalledWith('completeIfPast', {
    eventId: 'event',
    userId: 'owner',
  });
  expect(notify).not.toHaveBeenCalled();
});
