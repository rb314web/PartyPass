import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../../config/firebase';
import { queryClient } from '../../config/queryClient';

export function refreshDashboard() {
  void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
}

export async function eventCommand(
  action:
    | 'create'
    | 'duplicate'
    | 'delete'
    | 'resolveGuestConflict'
    | 'removeGuest'
    | 'changeParty'
    | 'addGuest',
  data: Record<string, unknown>
) {
  const command = httpsCallable<unknown, { id: string; seats?: number; partyVersion?: number }>(
    await getFirebaseFunctions(),
    'eventCommand'
  );
  const result = await command({ ...data, action });
  refreshDashboard();
  return result.data;
}
