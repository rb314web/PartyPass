import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { AuthService } from './authService';

const store = vi.hoisted(() => ({
  setDoc: vi.fn(),
  exists: false,
}));
vi.mock('../../config/firebase', () => ({ auth: { currentUser: null } }));
vi.mock('../../config/firestore', () => ({ db: {} }));
vi.mock('../emailService', () => ({
  default: { sendVerification: vi.fn(async () => Promise.reject(new Error('offline'))) },
}));
vi.mock('firebase/auth', async original => ({
  ...(await original<typeof import('firebase/auth')>()),
  setPersistence: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(async () => ({ exists: () => store.exists })),
  setDoc: store.setDoc,
  updateDoc: vi.fn(),
  Timestamp: { now: () => ({ toDate: () => new Date(0) }) },
}));

it.each(['auth/invalid-credential', 'auth/invalid-login-credentials'])(
  'explains %s without exposing the Firebase message',
  async code => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValueOnce({
      code,
      message: 'Firebase: Error (' + code + ').',
    });
    await expect(AuthService.login('a@example.test', 'x')).rejects.toEqual({
      code,
      message: 'Nieprawidłowy adres e-mail lub hasło',
    });
  }
);

it('restores a missing profile after an interrupted registration', async () => {
  vi.mocked(signInWithEmailAndPassword).mockResolvedValueOnce({
    user: { uid: 'u', email: 'a@example.test', displayName: null, emailVerified: true },
  } as never);
  const user = await AuthService.login('a@example.test', 'x');
  expect(user).toMatchObject({ id: 'u', email: 'a@example.test', planType: 'starter' });
  expect(store.setDoc).toHaveBeenCalledTimes(1);
  expect(store.setDoc.mock.calls[0][1]).not.toHaveProperty('paidUntil');
});

it('completes registration when the verification e-mail cannot be sent', async () => {
  vi.mocked(createUserWithEmailAndPassword).mockResolvedValueOnce({
    user: { uid: 'new', email: 'b@example.test' },
  } as never);
  vi.mocked(sendEmailVerification).mockRejectedValueOnce({
    code: 'auth/too-many-requests',
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(
    AuthService.register({
      email: 'b@example.test',
      password: 'Example-test-456!',
      firstName: 'Ala',
      lastName: 'Test',
      planType: 'starter',
    })
  ).resolves.toMatchObject({ id: 'new', email: 'b@example.test' });
  warn.mockRestore();
});
