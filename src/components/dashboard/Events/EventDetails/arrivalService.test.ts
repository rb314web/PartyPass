import { identifyInvitation } from './arrivalService';

const getDocsFromServer = vi.hoisted(() => vi.fn());
vi.mock('../../../../config/firestore', () => ({ db: {} }));
vi.mock('../../../../config/firebase', () => ({ auth: {} }));
vi.mock('firebase/firestore', async original => ({
  ...(await original<typeof import('firebase/firestore')>()),
  collection: vi.fn(),
  where: vi.fn((...args) => args),
  query: vi.fn((...args) => args),
  limit: vi.fn(),
  getDocsFromServer,
}));

beforeEach(() => {
  getDocsFromServer.mockReset().mockResolvedValue({
    size: 1,
    docs: [{ data: () => ({ eventGuestId: 'guest' }) }],
  });
});

// Link z e-maila ma adres APP_BASE_URL, a panel może działać pod inną domeną.
it.each([window.location.origin, 'https://partypass.example', 'https://www.partypass.example'])(
  'recognises an invitation link issued under %s',
  async origin => {
    expect(await identifyInvitation('event', origin + '/rsvp/token-1')).toBe('guest');
    expect(getDocsFromServer.mock.calls[0][0]).toEqual(
      expect.arrayContaining([
        ['eventId', '==', 'event'],
        ['token', '==', 'token-1'],
      ])
    );
  }
);

it.each(['/login', '/rsvp/', '/rsvp/a/b', '/other/token-1', '/rsvp/a%20b'])(
  'ignores a code with the path %s',
  async path => {
    expect(await identifyInvitation('event', 'https://partypass.example' + path)).toBeNull();
    expect(getDocsFromServer).not.toHaveBeenCalled();
  }
);
