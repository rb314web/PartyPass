import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { sendEmailVerification } from 'firebase/auth';
import { auth } from '../../../config/firebase';
import EmailService from '../../../services/emailService';
import VerifyEmailBanner from './VerifyEmailBanner';

vi.mock('../../../config/firebase', () => ({ auth: {} }));
vi.mock('../../../services/emailService', () => ({ default: { sendVerification: vi.fn() } }));
vi.mock('firebase/auth', () => ({ sendEmailVerification: vi.fn() }));

const account = {
  email: 'owner@example.test',
  emailVerified: false,
  reload: vi.fn(async () => {}),
  getIdToken: vi.fn(async () => 'token'),
};

const open = (state?: object) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/dashboard', state }]}>
      <VerifyEmailBanner />
    </MemoryRouter>
  );

beforeEach(() => {
  account.emailVerified = false;
  vi.clearAllMocks();
  Object.assign(auth, { currentUser: account, languageCode: null });
});

it('sends the PartyPass message without asking Firebase for another one', async () => {
  open();
  await userEvent.click(screen.getByRole('button', { name: 'Wyślij link ponownie' }));
  expect(EmailService.sendVerification).toHaveBeenCalledWith('pl');
  expect(sendEmailVerification).not.toHaveBeenCalled();
  expect(screen.getByText(/nowy link na owner@example.test/)).toBeVisible();
});

it('falls back to the Firebase message in the app language', async () => {
  vi.mocked(EmailService.sendVerification).mockRejectedValueOnce(new Error('limit'));
  open();
  await userEvent.click(screen.getByRole('button', { name: 'Wyślij link ponownie' }));
  expect(sendEmailVerification).toHaveBeenCalledWith(account);
  expect(auth.languageCode).toBe('pl');
  expect(screen.getByText(/nowy link na owner@example.test/)).toBeVisible();
});

it('allows another attempt after a failure', async () => {
  vi.mocked(EmailService.sendVerification).mockRejectedValueOnce(new Error('limit'));
  vi.mocked(sendEmailVerification).mockRejectedValueOnce(new Error('limit'));
  open();
  await userEvent.click(screen.getByRole('button', { name: 'Wyślij link ponownie' }));
  expect(screen.getByText(/Nie udało się wysłać linku/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Wyślij link ponownie' })).toBeEnabled();
});

it('disappears and refreshes the token when the user returns after confirming', async () => {
  open();
  account.emailVerified = true;
  await act(async () => window.dispatchEvent(new Event('focus')));
  expect(screen.queryByRole('button', { name: 'Wyślij link ponownie' })).not.toBeInTheDocument();
  expect(screen.getByText(/Adres e-mail potwierdzony/)).toBeVisible();
  expect(account.getIdToken).toHaveBeenCalledWith(true);
});

it('stays hidden for a confirmed address', () => {
  account.emailVerified = true;
  const { container } = open();
  expect(container).toBeEmptyDOMElement();
});

it('confirms the address right after the link from the e-mail', async () => {
  account.emailVerified = true;
  open({ emailConfirmed: true });
  expect(screen.getByText(/Adres e-mail potwierdzony/)).toBeVisible();
  await userEvent.click(screen.getByRole('button'));
  expect(screen.queryByText(/Adres e-mail potwierdzony/)).not.toBeInTheDocument();
});
