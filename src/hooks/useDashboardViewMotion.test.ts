import { act, renderHook } from '@testing-library/react';
import { useDashboardViewMotion } from './useDashboardViewMotion';

const renderView = () =>
  renderHook(() =>
    useDashboardViewMotion({ variant: 'async', pageClass: 'events' })
  );

describe('useDashboardViewMotion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('skips the skeleton for fast requests without flashing empty content', () => {
    const { result } = renderView();
    expect(result.current.showContent).toBe(false);
    act(() => vi.advanceTimersByTime(100));
    expect(result.current.showLoader).toBe(false);
    act(() => result.current.finishLoading());
    expect(result.current.showContent).toBe(true);
    act(() => vi.advanceTimersByTime(100));
    expect(result.current.showLoader).toBe(false);
  });

  it('fades out the skeleton when slow data arrives', () => {
    const { result } = renderView();
    act(() => vi.advanceTimersByTime(151));
    expect(result.current.showLoader).toBe(true);
    act(() => result.current.finishLoading());
    expect(result.current.showContent).toBe(true);
    expect(result.current.showLoader).toBe(true);
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.showLoader).toBe(false);
  });

  it('keeps the skeleton visible if loading restarts during the fade', () => {
    const { result } = renderView();
    act(() => vi.advanceTimersByTime(160));
    act(() => result.current.finishLoading());
    act(() => result.current.startLoading());
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.showLoader).toBe(true);
    expect(result.current.showContent).toBe(false);
  });

  it('removes the skeleton immediately with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    try {
      const { result } = renderView();
      act(() => vi.advanceTimersByTime(160));
      act(() => result.current.finishLoading());
      expect(result.current.showLoader).toBe(false);
      expect(result.current.showContent).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
