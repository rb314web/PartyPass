import type { CSSProperties } from 'react';

export const DASHBOARD_LOADER_DELAY_MS = 150;
export const DASHBOARD_CONTENT_REVEAL_MS = 180;
export const DASHBOARD_MIN_LOADER_MS = 0;

export const dashboardMotionStyle = {
  '--dashboard-delay': `${DASHBOARD_LOADER_DELAY_MS}ms`,
  '--dashboard-fade': `${DASHBOARD_CONTENT_REVEAL_MS}ms`,
} as CSSProperties;
