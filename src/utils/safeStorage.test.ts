import { safeStorage } from './safeStorage';

describe('safeStorage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('reads and writes when storage is available', () => {
    expect(safeStorage.setItem('k', 'v')).toBe(true);
    expect(safeStorage.getItem('k')).toBe('v');
    safeStorage.removeItem('k');
    expect(safeStorage.getItem('k')).toBeNull();
  });

  it('does not throw when accessing localStorage itself throws (blocked site data)', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    expect(safeStorage.getItem('k')).toBeNull();
    expect(safeStorage.setItem('k', 'v')).toBe(false);
    expect(safeStorage.keysWithPrefix('k')).toEqual([]);
    expect(() => safeStorage.removeItem('k')).not.toThrow();
  });

  it('returns false when a write fails (quota exceeded)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    expect(safeStorage.setItem('k', 'v')).toBe(false);
  });
});
