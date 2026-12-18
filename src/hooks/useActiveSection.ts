import { useEffect, useState } from 'react';

/** Pasek „czytania” w górnej części ekranu: sekcja, która go przecina, jest aktywna. */
const READING_LINE_MARGIN = '-35% 0px -60% 0px';
const SKELETON_CLASS = 'landing-section-skeleton';

/**
 * Scroll-spy: zwraca id sekcji, która jest aktualnie w górnej części ekranu
 * (albo `null`, gdy żadna, np. w hero). Sekcje ładowane lazy są dołączane,
 * gdy pojawią się w DOM (skeletony są pomijane).
 */
export function useActiveSection(sectionIds: readonly string[], enabled = true): string | null {
  const [activeId, setActiveId] = useState<string | null>(null);
  const idsKey = sectionIds.join('|');

  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') {
      setActiveId(null);
      return;
    }

    const ids = idsKey ? idsKey.split('|') : [];
    const visible = new Set<string>();
    const observed = new WeakSet<Element>();

    const pickActive = () => {
      // Pierwsza w kolejności strony spośród przecinających pasek.
      const next = ids.find((id) => visible.has(id)) ?? null;
      setActiveId((prev) => (prev === next ? prev : next));
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const { id } = entry.target as HTMLElement;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        });
        pickActive();
      },
      { rootMargin: READING_LINE_MARGIN, threshold: 0 }
    );

    const observeSections = () => {
      ids.forEach((id) => {
        const element = document.getElementById(id);
        if (!element || observed.has(element) || element.classList.contains(SKELETON_CLASS)) {
          return;
        }
        observed.add(element);
        observer.observe(element);
      });
    };

    observeSections();

    const mutationObserver =
      typeof MutationObserver === 'undefined' ? null : new MutationObserver(observeSections);
    mutationObserver?.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutationObserver?.disconnect();
      observer.disconnect();
    };
  }, [idsKey, enabled]);

  return activeId;
}
