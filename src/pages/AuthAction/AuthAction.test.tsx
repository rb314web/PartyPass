import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { applyActionCode } from 'firebase/auth';
import { auth } from '../../config/firebase';
import AuthAction from './AuthAction';

vi.mock('../../config/firebase', () => ({ auth: { authStateReady: async () => {} } }));
vi.mock('firebase/auth', () => ({
  applyActionCode: vi.fn(async () => {}),
  sendEmailVerification: vi.fn(),
}));

const account = (emailVerified: boolean) => ({
  emailVerified,
  reload: vi.fn(async () => {}),
  getIdToken: vi.fn(async () => 'token'),
});
const Dashboard = () => <p>panel {JSON.stringify(useLocation().state)}</p>;
const open = (currentUser: ReturnType<typeof account> | null, query = 'mode=verifyEmail&oobCode=code') => {
  Object.assign(auth, { currentUser });
  render(
    <MemoryRouter initialEntries={['/auth/action?' + query]}>
      <Routes>
        <Route path="/auth/action" element={<AuthAction />} />
        <Route path="/dashboard" element={<Dashboard />} />
      </Routes>
    </MemoryRouter>
  );
};
const expired = () =>
  vi.mocked(applyActionCode).mockRejectedValueOnce({ code: 'auth/invalid-action-code' });

beforeEach(() => vi.clearAllMocks());

it('opens the dashboard with a confirmation for a signed-in organizer', async () => {
  const user = account(true);
  open(user);
  expect(await screen.findByText('panel {"emailConfirmed":true}')).toBeVisible();
  expect(applyActionCode).toHaveBeenCalledWith(auth, 'code');
  expect(user.getIdToken).toHaveBeenCalledWith(true);
});

it('treats a second click on a used link as confirmed', async () => {
  expired();
  open(account(true));
  expect(await screen.findByText('panel {"emailConfirmed":true}')).toBeVisible();
});

it('leads to sign-in when confirmed in another browser', async () => {
  open(null);
  expect(await screen.findByRole('heading', { name: 'Adres potwierdzony' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Zaloguj się' })).toHaveAttribute('href', '/login');
});

it('explains an expired link and returns an unverified organizer to the dashboard', async () => {
  expired();
  open(account(false));
  expect(await screen.findByRole('heading', { name: 'Link już nie działa' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Przejdź do panelu' })).toHaveAttribute('href', '/dashboard');
});

it('offers another attempt after a connection error', async () => {
  vi.mocked(applyActionCode).mockRejectedValueOnce({ code: 'auth/network-request-failed' });
  open(null);
  expect(await screen.findByRole('button', { name: 'Spróbuj ponownie' })).toBeVisible();
});

it('hands password reset over to the Firebase page without using the code', () => {
  const replace = vi.fn();
  vi.stubGlobal('location', { search: '?mode=resetPassword&oobCode=code', replace });
  Object.assign(auth, { app: { options: { authDomain: 'demo.firebaseapp.com' } } });
  open(null, 'mode=resetPassword&oobCode=code');
  vi.unstubAllGlobals();
  expect(replace).toHaveBeenCalledWith(
    'https://demo.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=code'
  );
  expect(applyActionCode).not.toHaveBeenCalled();
});
