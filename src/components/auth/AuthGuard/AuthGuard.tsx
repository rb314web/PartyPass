// components/auth/AuthGuard/AuthGuard.tsx
import React, { useEffect, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../../hooks/useAuth';
import AppLoader from '../../common/AppLoader/AppLoader';

interface AuthGuardProps {
  children: React.ReactNode;
  requireAuth?: boolean;
}

const AuthGuard: React.FC<AuthGuardProps> = ({
  children,
  requireAuth = true,
}) => {
  const { user, initializing } = useAuth();
  const location = useLocation();
  const wasSignedIn = useRef(false);

  useEffect(() => {
    if (user) wasSignedIn.current = true;
  }, [user]);

  if (initializing) {
    return <AppLoader />;
  }

  if (requireAuth && !user) {
    // Po wylogowaniu kolejne konto zaczyna od pulpitu, nie od cudzej strony.
    const state = wasSignedIn.current ? null : { from: location };
    return <Navigate to="/login" state={state} replace />;
  }

  if (!requireAuth && user) {
    // Wróć do strony, z której niezalogowany użytkownik trafił do logowania.
    return <Navigate to={location.state?.from ?? '/dashboard'} replace />;
  }

  return <>{children}</>;
};

export default AuthGuard;
