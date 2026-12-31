import { tr } from '../i18n/tr';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { User } from '../types';
import payments from '../services/autopayService';

export const usePayments = (user?: User) => {
  const [isLoading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const history = useQuery({
    queryKey: ['payments', user?.id, user?.planType],
    enabled: !!user?.id,
    queryFn: () => payments.history(user!.id),
    retry: 1,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  const isConfigured = payments.isConfigured();
  const initiatePlanPayment = async (
    plan: string,
    cycle: 'monthly' | 'yearly'
  ) => {
    if (!user || !isConfigured || isLoading) return;
    setLoading(true);
    setError('');
    try {
      await payments.checkout(plan, cycle);
    } catch {
      setError(tr('Nie udało się rozpocząć płatności. Spróbuj ponownie później.'));
    } finally {
      setLoading(false);
    }
  };
  return {
    isLoading,
    error,
    history,
    isConfigured,
    initiatePlanPayment,
    resetState: () => setError(''),
  };
};
export default usePayments;
