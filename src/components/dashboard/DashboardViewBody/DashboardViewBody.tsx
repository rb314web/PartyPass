import { dashboardMotionStyle } from '../../../constants/dashboardMotion';
import React from 'react';

export interface DashboardViewBodyProps {
  showLoader: boolean;
  showContent: boolean;
  loader: React.ReactNode;
  children: React.ReactNode;
}

const DashboardViewBody: React.FC<DashboardViewBodyProps> = ({
  showLoader,
  showContent,
  loader,
  children,
}) => (
  <div
    className="dashboard-view__body"
    style={dashboardMotionStyle}
    aria-busy={!showContent}
  >
    {showLoader && (
      <div
        className={`dashboard-view__content-loading${
          showContent ? ' dashboard-view__content-loading--exit' : ''
        }`}
        aria-hidden={showContent}
      >
        {loader}
      </div>
    )}
    {showContent && (
      <div
        className={`dashboard-view__content${showLoader ? ' dashboard-view__content--enter' : ''}`}
      >
        {children}
      </div>
    )}
  </div>
);

export default DashboardViewBody;
