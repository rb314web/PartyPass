import React from 'react';
import { useLocation } from 'react-router-dom';
import {
  DelayedSkeleton,
  DashboardViewSkeletonVariant,
} from '../DashboardViewSkeleton/DashboardViewSkeleton';

const variantForPath = (pathname: string): DashboardViewSkeletonVariant => {
  if (pathname.includes('/analytics')) return 'analytics';
  if (/\/(settings|events\/(create|edit))(\/|$)/.test(pathname)) return 'form';
  if (/\/events\/[^/]+/.test(pathname)) return 'details';
  if (pathname.includes('/events')) return 'grid';
  if (pathname.match(/\/dashboard\/?$/)) return 'dashboard';
  return 'list';
};

const DashboardRouteFallback: React.FC = () => {
  const { pathname } = useLocation();
  return <DelayedSkeleton variant={variantForPath(pathname)} />;
};

export default DashboardRouteFallback;
