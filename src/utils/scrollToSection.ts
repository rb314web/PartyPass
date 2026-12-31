const SKELETON_CLASS = 'landing-section-skeleton';
const DEFAULT_TIMEOUT_MS = 4000;

type ScrollOptions = {
  /** Po tym czasie przewijamy do tego, co jest (np. skeletonu), i przestajemy czekać. */
  timeoutMs?: number;
  behavior?: ScrollBehavior;
};

const toId = (target: string) => (target.startsWith('#') ? target.slice(1) : target);

const findSection = (id: string) => (id ? document.getElementById(id) : null);

const isReady = (element: HTMLElement | null): element is HTMLElement =>
  element !== null && !element.classList.contains(SKELETON_CLASS);

/**
 * Przewija do sekcji landingu po id (`contact` lub `#contact`).
 * Jeśli sekcja jest jeszcze skeletonem (lazy) albo nie istnieje, czeka na jej
 * docelową wersję i dopiero wtedy przewija — pozycja nie „ucieka” po doładowaniu.
 *
 * `found` = czy w chwili wywołania była sekcja lub jej skeleton (jeśli nie,
 * nadal czekamy do `timeoutMs`). `cancel` przerywa czekanie (np. w cleanup useEffect).
 */
export function scrollToSectionWhenReady(
  target: string,
  { timeoutMs = DEFAULT_TIMEOUT_MS, behavior = 'smooth' }: ScrollOptions = {}
): { found: boolean; cancel: () => void } {
  const id = toId(target);
  const scrollTo = (element: HTMLElement) =>
    element.scrollIntoView({ behavior, block: 'start' });
  const current = findSection(id);

  if (isReady(current)) {
    scrollTo(current);
    return { found: true, cancel: () => {} };
  }

  if (typeof MutationObserver === 'undefined') {
    if (current) scrollTo(current);
    return { found: current !== null, cancel: () => {} };
  }

  // Skeleton jest już na stronie — przewiń od razu w jego okolice, a po
  // doładowaniu właściwej sekcji popraw pozycję.
  if (current) scrollTo(current);

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    observer.disconnect();
    window.clearTimeout(timeoutId);
  };

  const observer = new MutationObserver(() => {
    const element = findSection(id);
    if (isReady(element)) {
      finish();
      scrollTo(element);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const timeoutId = window.setTimeout(() => {
    const element = findSection(id);
    finish();
    if (element) scrollTo(element);
  }, timeoutMs);

  return { found: current !== null, cancel: finish };
}
