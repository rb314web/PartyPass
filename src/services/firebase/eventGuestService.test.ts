import { type QuerySnapshot, getDocs } from 'firebase/firestore';
import { invitationDiet } from '../../../functions/src/invitationDiet';
import { EventGuestService } from './eventGuestService';

vi.mock('../../config/firebase', () => ({
  auth: { currentUser: { uid: 'owner' } },
}));
vi.mock('../../config/firestore', () => ({ db: {} }));
vi.mock('./eventCommand', () => ({}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  documentId: vi.fn(),
  getDocs: vi.fn(),
  where: (_field: string, _op: string, value: string[]) => value,
  query: (_collection: unknown, _owner: unknown, ids: string[]) => ids,
}));

it.each([50, 500, 2000])(
  'loads all %i guests in bounded batches and reuses contacts on check-in',
  async size => {
    const stamp = { toDate: () => new Date(0) };
    const docs = Array.from({ length: size }, (_, i) => ({
      id: String(i),
      get: () => String(i),
      data: () => ({
        contactId: String(i),
        invitedAt: stamp,
        createdAt: stamp,
        invitedSeatCount: 1,
      }),
    }));
    const snapshot = { docs } as unknown as QuerySnapshot;
    const cache = new Map();
    let active = 0,
      peak = 0;
    const load = vi
      .mocked(getDocs)
      .mockClear()
      .mockImplementation(async query => {
        const ids = query as unknown as string[];
        expect(ids.length).toBeLessThanOrEqual(10);
        peak = Math.max(peak, ++active);
        await Promise.resolve();
        active--;
        return {
          docs: ids.map(id => ({ id, data: () => ({ firstName: 'Test' }) })),
        } as unknown as QuerySnapshot;
      });
    for (let i = 0; i < 2; i++) {
      const guests = await EventGuestService.fromGuestSnapshot(snapshot, cache);
      expect(guests).toHaveLength(size);
      expect(guests[0].contact.firstName).toBe('Test');
    }
    expect(peak).toBeLessThanOrEqual(4);
    expect(load).toHaveBeenCalledTimes(Math.ceil(size / 10));
  }
);

it.each([
  ['legacy', 'Ala Test — bez jaj · Jan Test — bez mleka'],
  ['partial', 'Ala Test — bez jaj · Jan Test — bez mleka'],
  ['cleared', 'Jan Test — bez mleka'],
  ['partner', 'Jan Test — bez mleka'],
  ['unidentified', ''],
])(
  'resolves %s diets consistently in the panel and directory',
  async (mode, expected) => {
    const partner = {
      firstName: 'Jan',
      lastName: 'Test',
      dietaryRestrictions: 'bez mleka',
    };
    const row = {
      eventId: 'event',
      contactId: 'contact',
      status: 'accepted',
      plusOneDetails: partner,
      attendingCount: ['partner', 'unidentified'].includes(mode) ? 1 : 2,
      attendingMemberIds: mode === 'partner' ? ['companion'] : [],
      ...(['partial', 'cleared'].includes(mode)
        ? {
            partyMembers: [
              {
                id: 'primary',
                role: 'primary',
                ...(mode === 'cleared' ? { dietaryRestrictions: '' } : {}),
              },
              { ...partner, id: 'companion', role: 'companion' },
            ],
          }
        : {}),
    };
    const guests = {
      docs: [{ id: 'guest', data: () => row, get: () => row.contactId }],
    } as unknown as QuerySnapshot;
    const contacts = {
      docs: [
        {
          id: 'contact',
          data: () => ({
            firstName: 'Ala',
            lastName: 'Test',
            dietaryRestrictions: 'bez jaj',
          }),
        },
      ],
    } as unknown as QuerySnapshot;
    vi.mocked(getDocs)
      .mockReset()
      .mockResolvedValueOnce(contacts)
      .mockResolvedValueOnce(guests)
      .mockResolvedValueOnce(contacts);
    const [g] = await EventGuestService.fromGuestSnapshot(guests);
    const history = await EventGuestService.getDirectoryLinks(['event']);
    expect(invitationDiet({ ...g, groupDietary: g.dietaryRestrictions })).toBe(
      expected
    );
    expect(history.get('event')?.get('contact')?.diet).toBe(expected);
  }
);

it.each([
  [undefined, 'bez jaj'],
  ['', ''],
  ['bez ryb', 'bez ryb'],
])(
  'uses single guest diet in history with override %s',
  async (override, expected) => {
    const data = {
      eventId: 'event',
      contactId: 'contact',
      status: 'accepted',
      rsvpDietaryRestrictions: override,
      invitedSeatCount: 1,
    };
    const guests = {
      docs: [{ data: () => data, get: (key: keyof typeof data) => data[key] }],
    } as unknown as QuerySnapshot;
    const contacts = {
      docs: [
        { id: 'contact', data: () => ({ dietaryRestrictions: 'bez jaj' }) },
      ],
    } as unknown as QuerySnapshot;
    vi.mocked(getDocs)
      .mockReset()
      .mockResolvedValueOnce(guests)
      .mockResolvedValueOnce(contacts);
    const history = await EventGuestService.getDirectoryLinks(['event']);
    expect(history.get('event')?.get('contact')?.diet).toBe(expected);
  }
);
