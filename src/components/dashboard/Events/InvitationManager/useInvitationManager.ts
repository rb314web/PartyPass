import { tr } from '../../../../i18n/tr';
import {
  beginProgress,
  readProgress,
  settleProgress,
  MailProgress,
} from './mailProgress';
import { httpsCallable } from '../../../../services/firebase/callable';
import { getFirebaseFunctions } from '../../../../config/firebase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRsvpDeadline } from '../../../../hooks/useRsvpDeadline';
import { NewRSVPService } from '../../../../services/firebase/newRSVPService';
import { InvitationService } from '../../../../services/firebase/invitationService';
import {
  Event,
  GuestInvitation,
  InvitationDelivery,
  InvitationKind,
  InvitationSendResult,
} from '../../../../types';
import {
  buildPrintHtml,
  countByFilter,
  DeliveryMethod,
  getDefaultMessage,
  getDefaultSubject,
  GuestFilter,
  matchesGuestFilter,
  normalizePhone,
  SendPhase,
} from './invitationManagerUtils';

function defaultRecipients(
  guests: GuestInvitation[],
  kind: InvitationKind,
  historyAvailable: boolean,
  progress: MailProgress | null
) {
  return guests
    .filter(guest => {
      if (!historyAvailable || guest.status !== 'pending') return false;
      const state = guest.manualEmail?.[kind];
      if (state?.status === 'sent' || state?.status === 'pending') return false;
      if (progress)
        return (
          progress.ids.includes(guest.eventGuestId) &&
          !state &&
          (kind === 'reminder' ||
            (!guest.latestAttempt && !guest.lastInvitationSentAt))
        );
      if (kind === 'reminder') return !state;
      return !guest.lastInvitationSentAt && !guest.latestAttempt;
    })
    .map(guest => guest.eventGuestId);
}

export function useInvitationManager(event: Event) {
  const progressKey = 'partypass:mail:' + event.userId + ':' + event.id;
  const [resume, setResume] = useState(false);
  const qrCache = useRef(new Map<string, Promise<string>>());
  function ensureQr(token: string) {
    const cached = qrCache.current.get(token);
    if (cached) return cached;
    const job = NewRSVPService.generateQRCode(token).catch(error => {
      qrCache.current.delete(token);
      throw error;
    });
    qrCache.current.set(token, job);
    return job;
  }
  const [invitations, setInvitations] = useState<GuestInvitation[]>([]);
  const { closed, checkDeadline } = useRsvpDeadline(event);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [filter, setFilter] = useState<GuestFilter>('pending');
  const [kind, setKind] = useState<InvitationKind>('invitation');
  const [method, setMethod] = useState<DeliveryMethod>('email');
  const [subject, setSubject] = useState(() =>
    getDefaultSubject('invitation', event.title)
  );
  const [message, setMessage] = useState('');
  const [includeQr, setIncludeQr] = useState(true);
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [phase, setPhase] = useState<SendPhase>('idle');
  const [sendResult, setSendResult] = useState<InvitationSendResult | null>(
    null
  );
  const [historyError, setHistoryError] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const generated = await NewRSVPService.generateInvitationsForEvent(
        event.id
      );

      let logs: Awaited<
        ReturnType<typeof InvitationService.getInvitationLogsForEvent>
      > = [];
      let historyAvailable = true;
      try {
        setHistoryError(false);
        logs = await InvitationService.getInvitationLogsForEvent(event.id);
      } catch {
        historyAvailable = false;
        setHistoryError(true);
      }

      const latest = new Map(
        logs
          .slice()
          .reverse()
          .map(log => [log.eventGuestId, log])
      );
      const lastSent = InvitationService.getLastSentByGuest(logs);
      const enriched = generated.map(inv => ({
        ...inv,
        latestAttempt: latest.get(inv.eventGuestId),
        lastInvitationSentAt:
          inv.lastInvitationSentAt ?? lastSent.get(inv.eventGuestId),
      }));

      setInvitations(enriched);
      setFilter('pending');

      const progress = readProgress(progressKey);
      const currentKind = progress?.kind ?? 'invitation';
      setKind(currentKind);
      const pendingIds = defaultRecipients(
        enriched,
        currentKind,
        historyAvailable,
        progress
      );
      setResume(!!progress && pendingIds.length > 0);
      setSelectedIds(pendingIds);
    } catch (err) {
      console.error(err);
      setLoadError(
        err instanceof Error && err.message.includes('Termin RSVP')
          ? tr('Termin RSVP minął. Zmień termin w edycji wydarzenia.')
          : tr('Nie udało się przygotować zaproszeń. Spróbuj ponownie.')
      );
    } finally {
      setLoading(false);
    }
  }, [event.id, progressKey]);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    setSubject(getDefaultSubject(kind, event.title));
    setMessage(getDefaultMessage(kind, event.title));
  }, [kind, event.title]);

  const eligible = useMemo(
    () =>
      kind === 'reminder'
        ? invitations.filter(inv => inv.status === 'pending')
        : invitations,
    [invitations, kind]
  );
  const visible = useMemo(
    () => eligible.filter(inv => matchesGuestFilter(inv, filter)),
    [eligible, filter]
  );

  const filterCounts = useMemo(
    () => ({
      all: eligible.length,
      pending: countByFilter(eligible, 'pending'),
      hasEmail: countByFilter(eligible, 'hasEmail'),
      hasPhone: countByFilter(eligible, 'hasPhone'),
    }),
    [eligible]
  );

  const selectable = visible.filter(guest =>
    method === 'sms'
      ? !!normalizePhone(guest.phone)
      : method !== 'email' || guest.manualEmail?.[kind]?.status !== 'pending'
  );
  const selected = selectable.filter(guest =>
    selectedIds.includes(guest.eventGuestId)
  );

  const emailCount = selected.filter(inv => inv.email?.trim()).length;
  const phoneCount = selected.filter(inv => normalizePhone(inv.phone)).length;

  const allVisibleSelected =
    selectable.length > 0 &&
    selectable.every(inv => selectedIds.includes(inv.eventGuestId));

  const toggleGuest = (id: string) => {
    if (sending.current || !selectable.some(guest => guest.eventGuestId === id))
      return;
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleAllVisible = () => {
    if (sending.current) return;
    const ids = selectable.map(v => v.eventGuestId);
    if (allVisibleSelected) {
      setSelectedIds(prev => prev.filter(id => !ids.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...ids])));
    }
  };

  const [copyNotice, setCopyNotice] = useState('');
  useEffect(() => {
    if (!copyNotice) return;
    const timer = window.setTimeout(() => setCopyNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [copyNotice]);
  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyNotice(tr('Skopiowano link RSVP.'));
    } catch {
      setCopyNotice(tr('Nie udało się skopiować linku. Otwórz podgląd QR i zaznacz adres.'));
    }
  };

  const downloadQr = async (inv: GuestInvitation) => {
    try {
      const link = document.createElement('a');
      link.download = 'qr-' + inv.firstName + '-' + inv.lastName + '.png';
      link.href = await ensureQr(inv.rsvpToken);
      link.click();
    } catch {
      setSendError(tr('Nie udało się wygenerować kodu QR.'));
    }
  };

  const previewQr = async (token: string | null) => {
    setPreviewToken(token);
    if (!token) return;
    try {
      const qrCode = await ensureQr(token);
      setInvitations(rows =>
        rows.map(row => (row.rsvpToken === token ? { ...row, qrCode } : row))
      );
    } catch {
      setPreviewToken(current => (current === token ? null : current));
      setSendError(tr('Nie udało się wygenerować kodu QR.'));
    }
  };

  const openPrint = async (items: GuestInvitation[]) => {
    const win = window.open('', '_blank');
    if (!win) throw new Error(tr('Zezwól na otwarcie okna wydruku.'));
    try {
      win.opener = null;
      win.document.body.textContent = tr('Przygotowuję kody QR…');
      const cards = [];
      for (const guest of items) {
        if (win.closed) throw new Error(tr('Zamknięto okno wydruku.'));
        cards.push({ ...guest, qrCode: await ensureQr(guest.rsvpToken) });
      }
      win.document.open();
      win.document.write(buildPrintHtml(event, cards));
      win.document.close();
      await Promise.all(
        Array.from(win.document.images, image => image.decode())
      );
      win.print();
    } catch (error) {
      win.close();
      throw error;
    }
  };

  const guestById = new Map(
    invitations.map(guest => [guest.eventGuestId, guest])
  );
  const issues = (sendResult?.results ?? []).flatMap(item => {
    const guest = guestById.get(item.eventGuestId);
    if (!guest || item.status === 'sent') return [];
    return [{ guest, item }];
  });
  const retryGuests = issues
    .filter(({ item }) => item.status === 'failed' && item.retryable !== false)
    .map(({ guest }) => guest);

  const clearFeedback = () => {
    setPhase('idle');
    setSendResult(null);
    setSendError(null);
  };

  const sending = useRef(false);
  const send = async (batch: GuestInvitation[], retry = false) => {
    if (!batch.length || sending.current || checkDeadline()) return;
    const previous = readProgress(progressKey, kind);
    if (method === 'email') {
      if (batch.some(g => g.manualEmail?.[kind]?.status === 'pending')) {
        setSendError(
          tr('Wysyłka trwa lub wynik jest nieznany. Sprawdź historię u dostawcy.')
        );
        return;
      }
      const repeat = batch.filter(
        g =>
          previous?.unknownIds.includes(g.eventGuestId) ||
          (!retry && previous?.failedIds.includes(g.eventGuestId)) ||
          g.manualEmail?.[kind]?.status === 'sent' ||
          (kind === 'invitation' &&
            (g.lastInvitationSentAt ||
              (g.latestAttempt?.status === 'failed' && !retry)))
      );
      if (
        repeat.length &&
        !window.confirm(
          tr('Ponownie wysłać wiadomość do ') +
            repeat.length +
            tr(' wcześniej obsłużonych odbiorców? Sprawdź historię, aby uniknąć duplikatów.')
        )
      )
        return;
    }
    const dispatchId =
      method !== 'email'
        ? ''
        : resume &&
            previous &&
            batch.every(g => previous.ids.includes(g.eventGuestId))
          ? previous.id
          : crypto.randomUUID();
    let attempt: MailProgress | undefined;
    sending.current = true;
    setPhase('sending');
    setSendError(null);
    setSendResult(null);

    const finish = (result: InvitationSendResult) => {
      const current = new Map(
        result.results.map(item => [item.eventGuestId, item])
      );
      const results =
        retry && sendResult
          ? sendResult.results.map(
              item => current.get(item.eventGuestId) ?? item
            )
          : result.results;
      const count = (status: 'sent' | 'failed' | 'skipped') =>
        results.filter(item => item.status === status).length;
      const failed = count('failed');
      setSendResult({
        results,
        failed,
        sent: count('sent'),
        skipped: count('skipped'),
      });
      setPhase(failed ? 'error' : 'success');
      setSelectedIds([]);
      const now = new Date();
      setInvitations(previous =>
        previous.map(guest => {
          const outcome = current.get(guest.eventGuestId);
          if (!outcome) return guest;
          return {
            ...guest,
            ...(method === 'email' &&
              outcome.status === 'sent' && {
                manualEmail: {
                  ...guest.manualEmail,
                  [kind]: { id: dispatchId, status: 'sent' as const },
                },
              }),
            latestAttempt: {
              channel: method,
              status: outcome.status,
              sentAt: now,
            },
            lastInvitationSentAt:
              outcome.status === 'sent' ? now : guest.lastInvitationSentAt,
          };
        })
      );
    };

    try {
      if (method === 'email') {
        attempt = {
          id: dispatchId,
          attempt: crypto.randomUUID(),
          kind,
          ids: batch.map(g => g.eventGuestId),
          unknownIds: [],
          failedIds: [],
          expires: Date.now() + 86400000,
        };
        const delivery: InvitationDelivery = {
          onBatchStart: beginProgress(progressKey, attempt),
          dispatchId,
          method,
          recipients: batch.map(guest => guest.email),
          subject,
          message,
          includeQR: includeQr,
          kind,
        };
        const result = await NewRSVPService.sendEmailInvitations(
          batch,
          event,
          delivery
        );
        settleProgress(progressKey, attempt, batch, result);
        finish(result);
        setResume(false);
      } else if (method === 'sms') {
        const sendSms = httpsCallable<
          {
            eventId: string;
            kind: InvitationKind;
            recipients: {
              eventGuestId: string;
              rsvpToken: string;
              expectedPhone: string;
            }[];
          },
          InvitationSendResult
        >(await getFirebaseFunctions(), 'sendSmsInvitations', {
          timeout: 550000,
        });
        const { data } = await sendSms({
          eventId: event.id,
          kind,
          recipients: batch.flatMap(({ eventGuestId, rsvpToken, phone }) => {
            const expectedPhone = normalizePhone(phone);
            return expectedPhone
              ? [{ eventGuestId, rsvpToken, expectedPhone }]
              : [];
          }),
        });
        finish(data);
      } else {
        await openPrint(batch);
        setPhase('success');
      }
    } catch (err) {
      const partial = (err as { sendResult?: InvitationSendResult } | null)
        ?.sendResult;
      if (attempt) settleProgress(progressKey, attempt, batch, partial);
      if (partial) finish(partial);
      else {
        setSelectedIds([]);
        setSendError(
          err instanceof Error
            ? err.message
            : tr('Nie udało się potwierdzić wysyłki.')
        );
        setPhase('error');
      }
    } finally {
      sending.current = false;
    }
  };

  const canSend =
    !closed &&
    selected.length > 0 &&
    phase !== 'sending' &&
    (method !== 'email' || (emailCount > 0 && emailCount <= 100)) &&
    (method !== 'sms' || (phoneCount > 0 && selected.length <= 50));

  const previewGuest = previewToken
    ? (invitations.find(i => i.rsvpToken === previewToken) ?? null)
    : null;

  return {
    loading,
    loadError: closed
      ? tr('Termin RSVP minął. Zmień termin w edycji wydarzenia przed wysyłką.')
      : loadError,
    invitations,
    visible,
    filter,
    setFilter: (next: GuestFilter) => {
      if (next === filter || sending.current) return;
      setFilter(next);
      setSelectedIds([]);
      clearFeedback();
    },
    filterCounts,
    kind,
    setKind: (next: InvitationKind) => {
      if (next === kind || sending.current) return;
      clearFeedback();
      const progress = readProgress(progressKey, next);
      const ids = defaultRecipients(invitations, next, !historyError, progress);
      setResume(!!progress && ids.length > 0);
      setSelectedIds(ids);
      setKind(next);
    },
    selectedIds: selected.map(guest => guest.eventGuestId),
    hasSelectable: selectable.length > 0,
    toggleGuest,
    toggleAllVisible,
    allVisibleSelected,
    selected,
    emailCount,
    phoneCount,
    method,
    setMethod: (next: DeliveryMethod) => {
      if (next === method || phase === 'sending') return;
      clearFeedback();
      if (next === 'sms')
        setSelectedIds(ids =>
          ids.filter(id => normalizePhone(guestById.get(id)?.phone))
        );
      if (next === 'email')
        setSelectedIds(ids =>
          ids.filter(
            id => guestById.get(id)?.manualEmail?.[kind]?.status !== 'pending'
          )
        );
      setMethod(next);
    },
    subject,
    setSubject,
    message,
    setMessage,
    includeQr,
    setIncludeQr,
    phase,
    sendResult,
    historyError,
    sendError,
    issues,
    retryCount: retryGuests.length,
    retryFailed: () => send(retryGuests, true),
    send: () => {
      if (canSend) return send(selected);
    },
    canSend,
    previewToken,
    setPreviewToken: previewQr,
    resume,
    previewGuest,
    copyLink,
    copyNotice,
    downloadQr,
    reload,
  };
}
