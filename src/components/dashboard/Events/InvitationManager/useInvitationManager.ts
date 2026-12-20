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
  const [sendError, setSendError] = useState<string | null>(null);
  const emailSetup = InvitationService.getEmailSetupStatus();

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
        logs = await InvitationService.getInvitationLogsForEvent(event.id);
      } catch {
        // opcjonalne
      }

      const lastSent = InvitationService.getLastSentByGuest(logs);
      const enriched = generated.map(inv => ({
        ...inv,
        lastInvitationSentAt:
          inv.lastInvitationSentAt ?? lastSent.get(inv.eventGuestId),
      }));

      setInvitations(enriched);

      const pendingIds = enriched
        .filter(i => i.status === 'pending' || i.status === 'maybe')
        .map(i => i.eventGuestId);
      setSelectedIds(
        pendingIds.length > 0 ? pendingIds : enriched.map(i => i.eventGuestId)
      );
    } catch (err) {
      console.error(err);
      setLoadError('Nie udało się przygotować zaproszeń. Spróbuj ponownie.');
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

  const visible = useMemo(
    () => invitations.filter(inv => matchesGuestFilter(inv, filter)),
    [invitations, filter]
  );

  const filterCounts = useMemo(
    () => ({
      all: invitations.length,
      pending: countByFilter(invitations, 'pending'),
      hasEmail: countByFilter(invitations, 'hasEmail'),
      hasPhone: countByFilter(invitations, 'hasPhone'),
    }),
    [invitations]
  );

  const selected = useMemo(
    () => invitations.filter(inv => selectedIds.includes(inv.eventGuestId)),
    [invitations, selectedIds]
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
    if (!batch.length || sending.current) return;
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
        previous.map(guest =>
          current.get(guest.eventGuestId)?.status === 'sent'
            ? { ...guest, lastInvitationSentAt: now }
            : guest
        )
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
    selected.length > 0 &&
    phase !== 'sending' &&
    (method !== 'email' ||
      (emailCount > 0 && (emailSetup.configured || emailCount <= 100))) &&
    (method !== 'sms' || (phoneCount > 0 && selected.length <= 50));

  const previewGuest = previewToken
    ? (invitations.find(i => i.rsvpToken === previewToken) ?? null)
    : null;

  return {
    loading,
    loadError,
    invitations,
    visible,
    filter,
    setFilter,
    filterCounts,
    kind,
    setKind: (next: InvitationKind) => {
      if (next === kind || sending.current) return;
      clearFeedback();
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
    sendError,
    emailSetup,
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
