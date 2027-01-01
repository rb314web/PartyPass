const KEY = 'partypass-stale-build-reload';
const RETRY_AFTER = 60_000;

/** Po wdrożeniu otwarta karta odwołuje się do plików, których już nie ma na serwerze. */
export function isMissingChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|importing a module script failed|unable to preload css/i.test(
    message
  );
}

/**
 * Jednorazowo wczytuje aktualną wersję aplikacji. Zapis czasu chroni przed pętlą,
 * więc bez dostępu do sessionStorage nie odświeżamy strony samoczynnie.
 */
export function reloadStaleBuild(
  error: unknown,
  reload = () => window.location.reload()
): boolean {
  if (!isMissingChunkError(error) || navigator.onLine === false) return false;
  try {
    const last = Number(sessionStorage.getItem(KEY)) || 0;
    if (Date.now() - last < RETRY_AFTER) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  reload();
  return true;
}
