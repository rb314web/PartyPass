import { type QuerySnapshot, getDocs } from 'firebase/firestore';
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
        expect(ids.length).toBeLessThanOrEqual(30);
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
    expect(load).toHaveBeenCalledTimes(Math.ceil(size / 30));
  }
);
