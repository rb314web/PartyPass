import { EventService } from '../../../../services/firebase/eventService';
import type { Event as PartyEvent } from '../../../../types';
import { watchCompletion } from './watchCompletion';

vi.mock('../../../../services/firebase/eventService', () => ({
  EventService: { completeIfPast: vi.fn(), getEventById: vi.fn() },
}));

const run = vi.mocked(EventService.completeIfPast);
const read = vi.mocked(EventService.getEventById);
const receive = vi.fn();
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  read.mockResolvedValue({ status: 'completed' } as PartyEvent);
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

it('uses server time and rechecks when the event is postponed', async () => {
  run
    .mockResolvedValueOnce(3000)
    .mockResolvedValueOnce(4000)
    .mockResolvedValueOnce(undefined);
  read.mockResolvedValueOnce({ status: 'active' } as PartyEvent);
  stop = watchCompletion('event', 'owner', receive);
  await vi.advanceTimersByTimeAsync(2999);
  expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(receive).toHaveBeenCalledWith({ status: 'active' });
  await vi.advanceTimersByTimeAsync(4000);
  expect(receive).toHaveBeenLastCalledWith({ status: 'completed' });
  expect(vi.getTimerCount()).toBe(0);
});

it('retries immediately on reconnect without retaining the previous timer', async () => {
  run
    .mockRejectedValueOnce({ code: 'functions/unavailable' })
    .mockResolvedValueOnce(undefined);
  stop = watchCompletion('event', 'owner', receive);
  await vi.advanceTimersByTimeAsync(100);
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(10000);
  expect(run).toHaveBeenCalledTimes(2);
  expect(receive).toHaveBeenCalledTimes(1);
});

it('backs off after transient errors and stops on unmount', async () => {
  run.mockRejectedValue(new Error('offline'));
  stop = watchCompletion('event', 'owner', receive);
  await vi.advanceTimersByTimeAsync(14999);
  expect(run).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(3);
  stop();
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(60000);
  expect(run).toHaveBeenCalledTimes(3);
});

it('ignores a late response after leaving the event', async () => {
  run.mockResolvedValueOnce(undefined);
  stop = watchCompletion('event', 'owner', receive);
  stop();
  await vi.advanceTimersByTimeAsync(1);
  expect(read).not.toHaveBeenCalled();
  expect(receive).not.toHaveBeenCalled();
});
