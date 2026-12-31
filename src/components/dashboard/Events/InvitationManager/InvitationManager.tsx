import { tr } from '../../../../i18n/tr';
import React from 'react';
import { Bell, Mail, Send } from 'lucide-react';
import { Event } from '../../../../types';
import LoadingSpinner from '../../../common/LoadingSpinner/LoadingSpinner';
import Modal from '../../../common/Modal/Modal';
import DeliveryPanel from './DeliveryPanel';
import GuestListPanel from './GuestListPanel';
import QrPreviewDialog from './QrPreviewDialog';
import { useInvitationManager } from './useInvitationManager';
import './InvitationManager.scss';

interface InvitationManagerProps {
  event: Event;
  onClose: () => void;
}

const InvitationManager: React.FC<InvitationManagerProps> = ({
  event,
  onClose,
}) => {
  const vm = useInvitationManager(event);

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={tr('Zaproszenia')}
        icon={<Send size={20} />}
        size="lg"
        closeDisabled={!!vm.previewToken || vm.phase === 'sending'}
        ariaLabel={tr('Zaproszenia')}
      >
        <div className="inv-modal inv-modal--embedded">
          <p className="inv-modal__meta">
            {tr('{{title}} · {{length}} gości ·', { title: event.title, length: vm.invitations.length })}{' '}
            {tr('{{pending}} bez odpowiedzi', { pending: vm.filterCounts.pending })}
          </p>

          <div
            className="inv-modal__segments"
            role="tablist"
            aria-label={tr('Typ wiadomości')}
          >
            <button
              type="button"
              role="tab"
              disabled={vm.phase === 'sending'}
              aria-selected={vm.kind === 'invitation'}
              className={`inv-modal__segment${vm.kind === 'invitation' ? ' is-active' : ''}`}
              onClick={() => vm.setKind('invitation')}
            >
              <Mail size={16} />
              {tr('Zaproszenie')}
            </button>
            <button
              type="button"
              role="tab"
              disabled={vm.phase === 'sending'}
              aria-selected={vm.kind === 'reminder'}
              className={`inv-modal__segment${vm.kind === 'reminder' ? ' is-active' : ''}`}
              onClick={() => vm.setKind('reminder')}
            >
              <Bell size={16} />
              {tr('Przypomnienie')}
            </button>
          </div>

          {vm.resume && vm.method === 'email' && <p role="status">{tr('Przywrócono odbiorców przerwanej wysyłki. Sprawdź ponownie temat i treść przed wznowieniem.')}</p>}
          {vm.copyNotice && !vm.previewGuest && <p role="status">{vm.copyNotice}</p>}
          {vm.historyError && <p role="alert">{tr('Nie udało się odczytać historii. Sprawdź poprzednie wysyłki przed ponowieniem.')}</p>}
          {vm.loading ? (
            <div className="inv-modal__loading">
              <LoadingSpinner
                variant="full"
                icon={<Mail />}
                title={tr('Przygotowanie zaproszeń')}
                subtitle={tr('Generuję linki RSVP…')}
              />
            </div>
          ) : vm.loadError ? (
            <div className="inv-modal__error">
              <p>{vm.loadError}</p>
              <button
                type="button"
                className="pp-btn pp-btn--outline"
                onClick={vm.reload}
              >
                {tr('Spróbuj ponownie')}
              </button>
            </div>
          ) : (
            <div className="inv-modal__layout">
              <GuestListPanel
                sms={vm.method === 'sms'}
                emailKind={vm.method === 'email' ? vm.kind : undefined}
                sending={vm.phase === 'sending'}
                visible={vm.visible}
                selectedIds={vm.selectedIds}
                totalCount={vm.filterCounts.all}
                filter={vm.filter}
                filterCounts={vm.filterCounts}
                hasSelectable={vm.hasSelectable}
                allVisibleSelected={vm.allVisibleSelected}
                onFilterChange={vm.setFilter}
                onToggleGuest={vm.toggleGuest}
                onToggleAllVisible={vm.toggleAllVisible}
                onPreview={vm.setPreviewToken}
                onCopy={vm.copyLink}
                onDownloadQr={vm.downloadQr}
              />
              <DeliveryPanel
                method={vm.method}
                onMethodChange={vm.setMethod}
                subject={vm.subject}
                onSubjectChange={vm.setSubject}
                message={vm.message}
                onMessageChange={vm.setMessage}
                includeQr={vm.includeQr}
                onIncludeQrChange={vm.setIncludeQr}
                phase={vm.phase}
                sendResult={vm.sendResult}
                sendError={vm.sendError}
                issues={vm.issues}
                retryCount={vm.retryCount}
                onRetry={vm.retryFailed}
                canSend={vm.canSend}
                isReminder={vm.kind === 'reminder'}
                selectedCount={vm.selected.length}
                emailCount={vm.emailCount}
                phoneCount={vm.phoneCount}
                onSend={vm.send}
              />
            </div>
          )}
        </div>
      </Modal>

      {vm.previewGuest && (
        <QrPreviewDialog
          guest={vm.previewGuest}
          onClose={() => vm.setPreviewToken(null)}
          onCopy={vm.copyLink}
          copyNotice={vm.copyNotice}
          onDownload={vm.downloadQr}
        />
      )}
    </>
  );
};

export default InvitationManager;
