import { act, renderHook } from '@testing-library/react';
import { AuthProvider, useAuth } from './useAuth';
import { auth } from '../config/firebase';

// Mock Firebase Auth
vi.mock('../config/firebase', () => ({
  auth: {
    onAuthStateChanged: vi.fn(() => vi.fn()),
    currentUser: null,
  },
}));

describe('useAuth', () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <AuthProvider>{children}</AuthProvider>
  );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('provides auth context', () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    expect(result.current.user).toBeNull();
    expect(result.current).toBeDefined();
  });

  it('handles auth state changes', () => {
    renderHook(() => ({ user: null }), { wrapper });

    expect(auth.onAuthStateChanged).toHaveBeenCalled();
  });
});
vi.mock('../config/firestore', () => ({ db: {} }));
const listener = vi.hoisted(() => ({ subscribe: vi.fn(), stop: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  onSnapshot: listener.subscribe,
}));

it('follows changes to the active plan and ignores the previous account after logout', async () => {
  const {AuthService} = await import('../services/firebase/authService');
  listener.subscribe.mockReturnValue(listener.stop);
  const receive = vi.fn();
  const stop = AuthService.onAuthStateChanged(receive);
  const change = vi.mocked(auth.onAuthStateChanged).mock.lastCall![0] as unknown as (user: {uid: string} | null) => Promise<void>;
  await change({ uid: 'owner' });
  const publish = listener.subscribe.mock.lastCall![2];
  const send = (planType: string) => publish({
    metadata: { hasPendingWrites: false },
    data: () => ({ createdAt: { toDate: () => new Date() }, planType }),
  });
  send('pro');
  expect(receive).toHaveBeenLastCalledWith(expect.objectContaining({planType:'pro'}));
  send('starter');
  expect(receive).toHaveBeenLastCalledWith(expect.objectContaining({planType:'starter'}));
  await change(null);
  send('enterprise');
  expect(receive).toHaveBeenLastCalledWith(null);
  expect(listener.stop).toHaveBeenCalledTimes(1);
  stop();
});

it('expires a paid profile locally without waiting for another snapshot', async () => {
  const {AuthService}=await import('../services/firebase/authService');
  vi.useFakeTimers();
  const subscribe=vi.spyOn(AuthService,'onAuthStateChanged').mockImplementation(receive=>{
    receive({id:'owner',planType:'pro',paidUntil:new Date(Date.now()+1500)} as import('../types').User);
    return vi.fn();
  });
  try {
    const {result}=renderHook(()=>useAuth(),{wrapper:AuthProvider});
    expect(result.current.user?.planType).toBe('pro');
    act(()=>{vi.advanceTimersByTime(1500);});
    expect(result.current.user?.planType).toBe('starter');
  } finally {
    subscribe.mockRestore();
    vi.useRealTimers();
  }
});
