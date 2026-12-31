import { renderHook, act } from '@testing-library/react';
import { useActiveSection } from './useActiveSection';

describe('useActiveSection', () => {
  let callback: IntersectionObserverCallback;
  const observe = vi.fn();

  beforeEach(() => {
    document.body.innerHTML = '';
    observe.mockClear();
    global.IntersectionObserver = vi.fn(function (cb: IntersectionObserverCallback) {
      callback = cb;
      return { observe, unobserve: vi.fn(), disconnect: vi.fn(), takeRecords: vi.fn() };
    }) as unknown as typeof IntersectionObserver;
  });

  const add = (id: string, skeleton = false) => {
    const el = document.createElement('section');
    el.id = id;
    if (skeleton) el.className = 'landing-section-skeleton';
    document.body.appendChild(el);
    return el;
  };

  const fire = (target: Element, isIntersecting: boolean) =>
    act(() =>
      callback(
        [{ target, isIntersecting } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver
      )
    );

  it('returns the first section (in page order) crossing the reading line', () => {
    const features = add('features');
    const pricing = add('pricing');
    const { result } = renderHook(() => useActiveSection(['features', 'pricing']));

    expect(result.current).toBeNull();

    fire(pricing, true);
    expect(result.current).toBe('pricing');

    fire(features, true);
    expect(result.current).toBe('features');

    fire(features, false);
    expect(result.current).toBe('pricing');
  });

  it('skips skeleton placeholders', () => {
    add('contact', true);
    renderHook(() => useActiveSection(['contact']));

    expect(observe).not.toHaveBeenCalled();
  });

  it('returns null when disabled', () => {
    add('features');
    const { result } = renderHook(() => useActiveSection(['features'], false));

    expect(result.current).toBeNull();
    expect(observe).not.toHaveBeenCalled();
  });
});
