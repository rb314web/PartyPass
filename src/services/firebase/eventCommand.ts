import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../../config/firebase';
import { queryClient } from '../../config/queryClient';

export function refreshDashboard() {
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}

export async function eventCommand(
  action:
    | 'create'
    | 'completeIfPast'
    | 'duplicate'
    | 'delete'
    | 'resolveGuestConflict'
    | 'removeGuest'
    | 'changeParty'
    | 'addGuest',
  data: Record<string, unknown>
) {
  const command = httpsCallable<
    unknown,
    {
      id: string;
      seats?: number;
      partyVersion?: number;
      changed?: boolean;
      retryAfterMs?: number;
    }
  >(await getFirebaseFunctions(), 'eventCommand');
  const result = await command({ ...data, action });
  if (action !== 'completeIfPast' || result.data.changed) refreshDashboard();
  return result.data;
}
