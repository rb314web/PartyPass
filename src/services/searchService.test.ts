import { EventService } from './firebase/eventService';
import { ContactService } from './firebase/contactService';
import { queryClient, queryKeys } from '../config/queryClient';
import SearchService from './searchService';

vi.mock('./firebase/eventService', () => ({
  EventService: { getUserEvents: vi.fn(), getDashboardEvents: vi.fn(async () => []) },
}));
vi.mock('./firebase/contactService', () => ({
  ContactService: { getAllContacts: vi.fn() },
}));

beforeEach(() => {
  vi.clearAllMocks();
  queryClient.clear();
});

it('continues past an empty filtered page', async () => {
  const cursor = { id: '100' } as NonNullable<
    Parameters<typeof EventService.getUserEvents>[3]
  >;
  const getPage = vi.mocked(EventService.getUserEvents);
  getPage.mockResolvedValueOnce({
    events: [],
    hasMore: true,
    lastDoc: cursor,
  } as Awaited<ReturnType<typeof getPage>>);
  getPage.mockResolvedValueOnce({
    events: [
      {
        id: '101',
        title: 'Bal',
        description: '',
        location: 'Kraków',
        createdAt: new Date(),
        date: new Date(),
      },
    ],
    hasMore: false,
    lastDoc: null,
  } as Awaited<ReturnType<typeof getPage>>);
  const matches = await SearchService.search('user', 'bal', {
    types: ['event'],
    status: 'active',
  });
  expect(matches[0].id).toBe('101');
  expect(getPage.mock.calls[1][3]).toBe(cursor);
});

it('does not cache incomplete results after a failed request', async () => {
  const contacts = vi.mocked(ContactService.getAllContacts);
  contacts
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([]);
  await expect(SearchService.search('user', 'anna')).rejects.toThrow('offline');

  await expect(SearchService.search('user', 'anna')).resolves.toEqual([]);
  expect(contacts).toHaveBeenCalledTimes(2);
});

it('reuses the source across terms and limits but isolates accounts', async () => {
  const contacts = vi
    .mocked(ContactService.getAllContacts)
    .mockResolvedValue([]);
  await Promise.all(
    ['an', 'anna'].map(term =>
      SearchService.search('one', term, { types: ['contact'] })
    )
  );
  await SearchService.search('one', 'ala', { types: ['contact'], limit: 10 });
  expect(contacts).toHaveBeenCalledTimes(1);
  await SearchService.search('two', 'ala', { types: ['contact'] });
  expect(contacts).toHaveBeenCalledTimes(2);
});

it('uses fresh dashboard events and contacts without another read', async () => {
  queryClient.setQueryData(queryKeys.dashboardEvents('owner'), []);
  queryClient.setQueryData(queryKeys.contacts('owner'), []);
  await SearchService.search('owner', 'ala');
  expect(EventService.getDashboardEvents).not.toHaveBeenCalled();
  expect(ContactService.getAllContacts).not.toHaveBeenCalled();
});
