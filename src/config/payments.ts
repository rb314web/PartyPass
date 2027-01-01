import { readEnv } from './env';

/** Osobny plik, bo autopayService dociąga Firestore, a cennik jest na stronie głównej. */
export const paymentsEnabled = () => readEnv('PAYMENTS_ENABLED') === 'true';
