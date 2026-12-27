import {
  beginProgress,
  MailProgress,
  readProgress,
  settleProgress,
} from './mailProgress';
import type { GuestInvitation } from '../../../../types';

const key = 'partypass:mail:user:event';
const attempt = (id: string, ids: string[]): MailProgress => ({
  id,
  attempt: id,
  ids,
  kind: 'invitation',
  unknownIds: [],
  failedIds: [],
  expires: Date.now() + 86400000,
});

afterEach(() => localStorage.clear());

it('excludes recipients submitted in another tab, even for overlapping lists', () => {
  const first = attempt('first', ['shared', 'remaining']);
  const second = attempt('second', ['shared']);
  beginProgress(key, first);
  beginProgress(key, second)(['shared']);
  expect(readProgress(key)).toMatchObject({
    id: 'first',
    ids: ['remaining'],
    unknownIds: ['shared'],
  });
  settleProgress(
    key,
    second,
    [{ eventGuestId: 'shared', email: 'a@example.test' } as GuestInvitation],
    {
      sent: 1,
      failed: 0,
      skipped: 0,
      results: [{ eventGuestId: 'shared', status: 'sent' }],
    }
  );
  expect(readProgress(key)).toMatchObject({ id: 'first', ids: ['remaining'] });
});

it.each(['', ':invitation'])(
  'resumes legacy entries with suffix "%s" and removes expired attempts',
  suffix => {
    const old = {
      id: 'old',
      kind: 'invitation',
      ids: ['one'],
      expires: Date.now() + 60000,
    };
    localStorage.setItem(key + suffix, JSON.stringify(old));
    const expired = { ...attempt('expired', ['two']), expires: Date.now() - 1 };
    beginProgress(key, expired);
    beginProgress(key, { ...attempt('other', ['one']), kind: 'reminder' })([
      'one',
    ]);
    expect(readProgress(key, 'invitation')).toMatchObject(old);
    expect(localStorage.getItem(key + ':attempt:expired')).toBeNull();
    expect(readProgress(key, 'reminder')?.ids).toEqual([]);
  }
);
