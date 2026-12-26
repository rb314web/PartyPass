import { prefersReducedMotion } from '../constants/languageMotion';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DASHBOARD_CONTENT_REVEAL_MS,
  DASHBOARD_MIN_LOADER_MS,
  DASHBOARD_LOADER_DELAY_MS,
} from '../constants/dashboardMotion';

export type DashboardViewMotionVariant = 'shell' | 'async';

type ShellOptions = {
  variant: 'shell';
  pageClass: string;
};

type AsyncOptions = {
  variant: 'async';
  pageClass: string;
  minLoaderMs?: number;
  initialLoading?: boolean;
  loaderLayout?: 'fullscreen' | 'inline';
};

export type UseDashboardViewMotionOptions = ShellOptions | AsyncOptions;

export type DashboardViewMotionResult =
  | {
      variant: 'shell';
      isLoading: false;
      showLoader: false;
      showContent: true;
      className: string;
    }
  | {
      variant: 'async';
      isLoading: boolean;
      /** Skeleton widoczny (z fade-out po załadowaniu) */
      showLoader: boolean;
      /** Treść zamontowana z animacją wejścia */
      showContent: boolean;
      className: string;
      startLoading: () => void;
      finishLoading: () => void;
      resetLoading: () => void;
    };

function buildViewClassName(
  pageClass: string,
  modifiers: string[] = []
): string {
  return [pageClass, 'dashboard-view', ...modifiers].filter(Boolean).join(' ');
}

export function useDashboardViewMotion(
  options: ShellOptions
): Extract<DashboardViewMotionResult, { variant: 'shell' }>;
export function useDashboardViewMotion(
  options: AsyncOptions
): Extract<DashboardViewMotionResult, { variant: 'async' }>;
export function useDashboardViewMotion(
  options: UseDashboardViewMotionOptions
): DashboardViewMotionResult {
  // Uwaga: hooki muszą być wywoływane bezwarunkowo (rules-of-hooks),
  // dlatego wariant 'shell' obsługujemy dopiero PRZY zwracaniu wyniku,
  // a nie wczesnym returnem przed hookami.
  const pageClass = options.pageClass;
  const minLoaderMs =
    options.variant === 'async'
      ? (options.minLoaderMs ?? DASHBOARD_MIN_LOADER_MS)
      : DASHBOARD_MIN_LOADER_MS;
  const initialLoading =
    options.variant === 'async' ? (options.initialLoading ?? true) : false;
  const loaderLayout =
    options.variant === 'async' ? (options.loaderLayout ?? 'inline') : 'inline';

  const [isLoading, setIsLoading] = useState(initialLoading);
  const [showLoader, setShowLoader] = useState(false);
  const showContent = !isLoading;
  const loaderStartedAt = useRef(Date.now());
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (isLoading === showLoader) return;
    if (
      !isLoading &&
      prefersReducedMotion()
    ) {
      setShowLoader(false);
      return;
    }
    const timer = setTimeout(
      () => setShowLoader(isLoading),
      isLoading ? DASHBOARD_LOADER_DELAY_MS : DASHBOARD_CONTENT_REVEAL_MS
    );
    return () => clearTimeout(timer);
  }, [isLoading, showLoader]);
  const cancelFinish = useCallback(() => {
    if (finishTimerRef.current !== null) {
      clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
  }, []);
  useEffect(() => cancelFinish, [cancelFinish]);
  const startLoading = useCallback(() => {
    cancelFinish();
    loaderStartedAt.current = Date.now();
    setIsLoading(true);
  }, [cancelFinish]);
  const finishLoading = useCallback(() => {
    cancelFinish();
    const delay = minLoaderMs - (Date.now() - loaderStartedAt.current);
    if (delay > 0) {
      finishTimerRef.current = setTimeout(() => {
        finishTimerRef.current = null;
        setIsLoading(false);
      }, delay);
    } else {
      setIsLoading(false);
    }
  }, [minLoaderMs, cancelFinish]);
  if (options.variant === 'shell') {
    return {
      variant: 'shell',
      isLoading: false,
      showLoader: false,
      showContent: true,
      className: buildViewClassName(pageClass, ['dashboard-view--ready']),
    };
  }

  const modifiers: string[] = ['dashboard-view--ready'];
  if (isLoading) {
    modifiers.push(
      loaderLayout === 'fullscreen'
        ? 'dashboard-view--loading'
        : 'dashboard-view--content-loading'
    );
  }

  return {
    variant: 'async',
    isLoading,
    showLoader,
    showContent,
    className: buildViewClassName(pageClass, modifiers),
    startLoading,
    finishLoading,
    resetLoading: startLoading,
  };
}
