import { queryClient, queryKeys } from '../../config/queryClient';
import { ContactService } from './contactService';

vi.mock('../../config/firebase', () => ({auth:{currentUser:{uid:'owner'}},getFirebaseFunctions:vi.fn()}));
vi.mock('../../config/firestore', () => ({db:{}}));
vi.mock('firebase/functions', () => ({httpsCallable: () => async () => ({data:{id:'contact',contact:{}}})}));

it('invalidates only the owner count after creation and deletion', async () => {
  const key = queryKeys.dashboardContactCount('owner');
  const other = queryKeys.dashboardContactCount('other');
  queryClient.setQueryData(other,8);
  queryClient.setQueryData(key,4);
  await ContactService.createContact('owner',{firstName:'Ola',lastName:'Nowak',email:'ola@example.test'} as Parameters<typeof ContactService.createContact>[1]);
  expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  queryClient.setQueryData(key,5);
  await ContactService.deleteContact('contact');
  expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(other)?.isInvalidated).toBe(false);
  queryClient.clear();
});
