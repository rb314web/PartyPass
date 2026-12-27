/**
 * Bezpieczny dostęp do localStorage.
 *
 * Przy zablokowanych danych witryn (np. Chrome „blokuj wszystkie pliki cookie”)
 * samo odwołanie do `window.localStorage` rzuca SecurityError, a zapis może rzucić
 * QuotaExceededError. Bez obsługi taki wyjątek przy starcie aplikacji daje białą
 * stronę. Ten wrapper zwraca `null` / ignoruje zapis zamiast rzucać.
 */
function getStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const safeStorage = {
  keysWithPrefix(prefix: string): string[] {
    try {
      const storage = getStorage();
      if (!storage) return [];
      return Object.keys(storage).filter(key => key.startsWith(prefix));
    } catch {
      return [];
    }
  },

  getItem(key: string): string | null {
    try {
      return getStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },

  /** Zwraca `false`, jeśli zapis się nie udał. */
  setItem(key: string, value: string): boolean {
    try {
      const storage = getStorage();
      if (!storage) return false;
      storage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },

  removeItem(key: string): void {
    try {
      getStorage()?.removeItem(key);
    } catch {
      // brak dostępu do storage — nic do usunięcia
    }
  },
};
