import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from '../../../../config/firebase';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  SendPhase,
} from './invitationManagerUtils';

export function useInvitationManager(event: Event) {
  const [invitations, setInvitations] = useState<GuestInvitation[]>([]);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const deadline = Math.min(
      event.date?.getTime() ?? Infinity,
      event.rsvpDeadline?.getTime() ?? Infinity
    );
    let timer: number;
    function check() {
      const remaining = deadline - Date.now();
      setClosed(remaining <= 0);
      if (remaining > 0 && Number.isFinite(remaining))
        timer = window.setTimeout(check, Math.min(remaining, 2147483647));
    }
    check();
    return () => window.clearTimeout(timer);
  }, [event.date, event.rsvpDeadline]);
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
      try {
        setHistoryError(false);
        logs = await InvitationService.getInvitationLogsForEvent(event.id);
      } catch {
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

      const pendingIds = enriched
        .filter(i => i.status === 'pending')
        .map(i => i.eventGuestId);
      setSelectedIds(pendingIds);
    } catch (err) {
      console.error(err);
      setLoadError(
        err instanceof Error && err.message.includes('Termin RSVP')
          ? 'Termin RSVP minął. Zmień termin w edycji wydarzenia.'
          : 'Nie udało się przygotować zaproszeń. Spróbuj ponownie.'
      );
    } finally {
      setLoading(false);
    }
  }, [event.id]);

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

  const selected = useMemo(
    () => visible.filter(inv => selectedIds.includes(inv.eventGuestId)),
    [visible, selectedIds]
  );

  const emailCount = selected.filter(inv => inv.email?.trim()).length;
  const phoneCount = selected.filter(inv => inv.phone?.trim()).length;

  const allVisibleSelected =
    visible.length > 0 &&
    visible.every(inv => selectedIds.includes(inv.eventGuestId));

  const toggleGuest = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleAllVisible = () => {
    const ids = visible.map(v => v.eventGuestId);
    if (allVisibleSelected) {
      setSelectedIds(prev => prev.filter(id => !ids.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...ids])));
    }
  };

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* ignore */
    }
  };

  const downloadQr = (inv: GuestInvitation) => {
    if (!inv.qrCode) return;
    const link = document.createElement('a');
    link.download = `qr-${inv.firstName}-${inv.lastName}.png`;
    link.href = inv.qrCode;
    link.click();
  };

  const openPrint = (items: GuestInvitation[]) => {
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.write(buildPrintHtml(event, items));
    win.document.close();
    win.print();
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
    if (!batch.length || sending.current || closed) return;
    if (
      Date.now() >=
      Math.min(
        event.date?.getTime() ?? Infinity,
        event.rsvpDeadline?.getTime() ?? Infinity
      )
    ) {
      setClosed(true);
      return;
    }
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
        const delivery: InvitationDelivery = {
          method,
          recipients: batch.map(guest => guest.email),
          subject,
          message,
          includeQR: includeQr,
          kind,
        };
        finish(
          await NewRSVPService.sendEmailInvitations(batch, event, delivery)
        );
      } else if (method === 'sms') {
        const sendSms = httpsCallable<
          {
            eventId: string;
            kind: InvitationKind;
            recipients: { eventGuestId: string; rsvpToken: string }[];
          },
          InvitationSendResult
        >(await getFirebaseFunctions(), 'sendSmsInvitations', {
          timeout: 550000,
        });
        const { data } = await sendSms({
          eventId: event.id,
          kind,
          recipients: batch.map(({ eventGuestId, rsvpToken }) => ({
            eventGuestId,
            rsvpToken,
          })),
        });
        finish(data);
      } else {
        openPrint(batch);
        setPhase('success');
      }
    } catch (err) {
      const partial = (err as { sendResult?: InvitationSendResult } | null)
        ?.sendResult;
      if (partial) finish(partial);
      else {
        setSelectedIds([]);
        setSendError(
          err instanceof Error
            ? err.message
            : 'Nie udało się potwierdzić wysyłki.'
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
      ? 'Termin RSVP minął. Zmień termin w edycji wydarzenia przed wysyłką.'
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
      if (next === 'reminder')
        setSelectedIds(ids =>
          ids.filter(id =>
            invitations.some(
              inv => inv.eventGuestId === id && inv.status === 'pending'
            )
          )
        );
      setKind(next);
    },
    selectedIds,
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
    setPreviewToken,
    previewGuest,
    copyLink,
    downloadQr,
    reload,
  };
}
