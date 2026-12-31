import { tr } from '../i18n/tr';
import { httpsCallable } from './firebase/callable';
import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  query,
  where,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { getFirebaseFunctions } from '../config/firebase';
import { db } from '../config/firestore';
import { readEnv } from '../config/env';

type Checkout = { endpoint: string; fields: Record<string, string> };
function payment(snapshot: DocumentSnapshot) {
  const data = snapshot.data();
  if (!data) throw new Error(tr('Nie znaleziono płatności.'));
  return {
    id: snapshot.id,
    amount: data.amount as string,
    currency: 'PLN',
    plan: data.plan as string,
    status: (data.requiresReview ? 'review' : data.status) as 'confirmed' | 'failed' | 'pending' | 'review',
    created_at: data.createdAt.toMillis() as number,
  };
}
export type Payment = ReturnType<typeof payment>;

const payments = {
  isConfigured: () => readEnv('PAYMENTS_ENABLED') === 'true',
  async checkout(plan: string, cycle: 'monthly' | 'yearly') {
    const begin = httpsCallable<{ plan: string; cycle: string }, Checkout>(
      await getFirebaseFunctions(),
      'beginPayment'
    );
    const { data } = await begin({ plan, cycle });
    const url = new URL(data.endpoint);
    if (
      !['https://pay.autopay.eu', 'https://testpay.autopay.eu'].includes(
        url.origin
      )
    )
      throw new Error(tr('Nieprawidłowa bramka płatności.'));
    const form = document.createElement('form');
    form.method = 'post';
    form.action = url.href;
    for (const [name, value] of Object.entries(data.fields)) {
      const field = document.createElement('input');
      field.type = 'hidden';
      field.name = name;
      field.value = value;
      form.append(field);
    }
    document.body.append(form);
    form.submit();
    form.remove();
  },
  async getPaymentStatus(id: string) {
    return payment(await getDocFromServer(doc(db, 'payments', id)));
  },
  async history(userId: string) {
    const orders = await getDocs(
      query(collection(db, 'payments'), where('userId', '==', userId))
    );
    return orders.docs.map(payment).sort((a, b) => b.created_at - a.created_at);
  },
};

export default payments;
