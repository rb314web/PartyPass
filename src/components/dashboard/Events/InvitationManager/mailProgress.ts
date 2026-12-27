import type {
  GuestInvitation,
  InvitationKind,
  InvitationSendResult,
} from '../../../../types';
import { safeStorage } from '../../../../utils/safeStorage';

export interface MailProgress {
  id: string;
  attempt: string;
  kind: InvitationKind;
  ids: string[];
  unknownIds: string[];
  failedIds: string[];
  finishedIds?: string[];
  expires: number;
}

function readEntry(key: string): MailProgress | null {
  try {
    const value = JSON.parse(safeStorage.getItem(key) || 'null');
    if (value?.expires <= Date.now()) {
      safeStorage.removeItem(key);
      return null;
    }
    if (
      typeof value?.id === 'string' &&
      [
        value.ids,
        value.unknownIds ?? [],
        value.failedIds ?? [],
        value.finishedIds ?? [],
      ].every(
        ids => Array.isArray(ids) && ids.every(id => typeof id === 'string')
      ) &&
      ['invitation', 'reminder'].includes(value.kind) &&
      value.expires > Date.now()
    )
      return {
        ...value,
        unknownIds: value.unknownIds ?? [],
        failedIds: value.failedIds ?? [],
      };
  } catch {
    /* Firestore still protects individual recipients. */
  }
  return null;
}

function attemptKey(key: string, attempt: MailProgress) {
  return key + ':attempt:' + attempt.attempt;
}

function readAttempts(key: string, kind?: InvitationKind) {
  // Include both previous layouts, which held one entry per event or kind.
  const keys = [key, key + ':invitation', key + ':reminder'];
  keys.push(...safeStorage.keysWithPrefix(key + ':attempt:'));
  return keys
    .map(readEntry)
    .filter(
      (entry): entry is MailProgress =>
        !!entry && (!kind || entry.kind === kind)
    )
    .sort((a, b) => b.expires - a.expires);
}

export function readProgress(
  key: string,
  kind?: InvitationKind
): MailProgress | null {
  const entries = readAttempts(key, kind);
  // Resume one dispatch at a time. A different tab may already have
  // submitted a recipient that this dispatch still lists as unstarted.
  let fallback: MailProgress | null = null;
  for (const currentKind of new Set(entries.map(entry => entry.kind))) {
    const group = entries.filter(entry => entry.kind === currentKind);
    const unknownIds = [...new Set(group.flatMap(entry => entry.unknownIds))];
    const failedIds = [...new Set(group.flatMap(entry => entry.failedIds))];
    const blocked = new Set([
      ...unknownIds,
      ...failedIds,
      ...group.flatMap(entry => entry.finishedIds ?? []),
    ]);
    for (const entry of group) {
      const ids = entry.ids.filter(id => !blocked.has(id));
      const progress = { ...entry, ids, unknownIds, failedIds };
      if (ids.length) return progress;
      if (unknownIds.length || failedIds.length) fallback ??= progress;
    }
  }
  return fallback;
}

export function beginProgress(key: string, attempt: MailProgress) {
  const storageKey = attemptKey(key, attempt);
  safeStorage.setItem(storageKey, JSON.stringify(attempt));

  // The tab may close before the callable returns. Mark each submitted
  // group uncertain until the complete result reconciles the outcomes.
  return (started: string[]) => {
    const current = readEntry(storageKey);
    if (current?.attempt !== attempt.attempt) return;
    const ids = current.ids.filter(id => !started.includes(id));
    const unknownIds = Array.from(new Set([...current.unknownIds, ...started]));
    safeStorage.setItem(
      storageKey,
      JSON.stringify({ ...current, ids, unknownIds })
    );
  };
}

// Only ids never submitted to the provider are eligible for automatic resume.
// An older open panel must not overwrite progress from a newer attempt.
export function settleProgress(
  key: string,
  attempt: MailProgress,
  batch: GuestInvitation[],
  result?: InvitationSendResult
) {
  const storageKey = attemptKey(key, attempt);
  if (readEntry(storageKey)?.attempt !== attempt.attempt) return;
  const outcomes = new Map(
    result?.results.map(item => [item.eventGuestId, item])
  );
  const ids: string[] = [];
  const unknownIds: string[] = [];
  const failedIds: string[] = [];
  const finishedIds: string[] = [];
  const otherPending = new Set(
    readAttempts(key, attempt.kind)
      .filter(entry => entry.attempt !== attempt.attempt)
      .flatMap(entry => entry.ids)
  );
  for (const guest of batch) {
    if (!guest.email?.trim()) continue;
    const id = guest.eventGuestId;
    const item = outcomes.get(id);
    if (!item || (item.status === 'failed' && item.retryable === false))
      unknownIds.push(id);
    else if (item.notStarted) ids.push(id);
    else if (item.status === 'failed') failedIds.push(id);
    else if (otherPending.has(id)) finishedIds.push(id);
  }
  if (
    !ids.length &&
    !unknownIds.length &&
    !failedIds.length &&
    !finishedIds.length
  )
    safeStorage.removeItem(storageKey);
  else
    safeStorage.setItem(
      storageKey,
      JSON.stringify({ ...attempt, ids, unknownIds, failedIds, finishedIds })
    );
}
