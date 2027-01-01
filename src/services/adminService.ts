import { auth, getFirebaseFunctions } from '../config/firebase';
import { httpsCallable } from './firebase/callable';

export type AdminPlan = 'starter' | 'pro' | 'enterprise';
export interface AdminOverview {
  total: number;
  recent: number;
  pro: number;
  enterprise: number;
  events: number;
  active: number;
  review: number;
}
export interface AdminUser {
  id: string;
  email: string;
  name: string;
  plan: AdminPlan;
  paidUntil: number | null;
  createdAt: number | null;
  lastSignIn: number | null;
  verified: boolean;
  disabled: boolean;
  isAdmin: boolean;
  events: number;
}
export interface AdminPayment {
  id: string;
  userId: string | null;
  email: string;
  amount: string;
  plan: string;
  cycle: string;
  status: 'confirmed' | 'failed' | 'pending' | 'review';
  remoteId: string;
  createdAt: number | null;
}

async function call<T>(action: string, args: object = {}) {
  const run = httpsCallable<object, T>(
    await getFirebaseFunctions(),
    'adminCommand'
  );
  return (await run({ action, ...args })).data;
}

const adminService = {
  async overview() {
    // Świeży token, aby zadziałało dopiero co potwierdzone konto.
    await auth.currentUser?.getIdToken(true);
    return call<AdminOverview>('overview');
  },
  users: (search: string, cursor: string | null) =>
    call<{ users: AdminUser[]; next: string | null }>('users', {
      search,
      cursor,
    }),
  payments: (review: boolean) =>
    call<{ payments: AdminPayment[] }>('payments', { review }),
  setPlan: (user: AdminUser, plan: AdminPlan, until: number | null) =>
    call('setPlan', {
      userId: user.id,
      plan,
      until,
      expectedPlan: user.plan,
      expectedUntil: user.paidUntil,
    }),
  setDisabled: (userId: string, disabled: boolean) =>
    call('setDisabled', { userId, disabled }),
  resolvePayment: (paymentId: string) => call('resolvePayment', { paymentId }),
};

export default adminService;
