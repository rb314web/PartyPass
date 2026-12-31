import { act, renderHook } from '@testing-library/react';
import { useRsvpDeadline } from './useRsvpDeadline';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('rechecks long delays, reschedules edits and stops when the form unmounts', () => {
  const start = Date.now();
  const month = 31 * 86400000;
  const date = new Date(start + month + 1000);
  const { result, rerender, unmount } = renderHook(
    (rsvpDeadline: Date) => useRsvpDeadline({ date, rsvpDeadline }),
    { initialProps: new Date(start + month) }
  );
  act(() => {
    vi.advanceTimersByTime(month - 1);
  });
  expect(result.current.closed).toBe(false);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(result.current.closed).toBe(true);
  rerender(new Date(+date + 1000));
  expect(result.current.closed).toBe(false);
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(result.current.closed).toBe(true);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('blocks submission even if a background tab has not yet fired its timer', () => {
  const date = new Date(Date.now() + 60000);
  const { result } = renderHook(() => useRsvpDeadline({ date }));
  vi.setSystemTime(date);
  act(() => {
    expect(result.current.checkDeadline()).toBe(true);
  });
  expect(result.current.closed).toBe(true);
});
