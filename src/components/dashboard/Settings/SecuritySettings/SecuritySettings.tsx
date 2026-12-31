import { tr } from '../../../../i18n/tr';
// components/dashboard/Settings/SecuritySettings/SecuritySettings.tsx
import React, { useState } from 'react';
import { Lock, Key, Eye, EyeOff, AlertTriangle, Trash2 } from 'lucide-react';
import { auth } from '../../../../config/firebase';
import { useAuth } from '../../../../hooks/useAuth';
import Toast, { Feedback } from '../../../common/Toast/Toast';
import Modal from '../../../common/Modal/Modal';
import { SectionHeading } from '../SettingsControls';
import { useToast } from '../../../../hooks/useToast';
import './SecuritySettings.scss';

const SecuritySettings: React.FC = () => {
  const confirmPhrase = tr('USUŃ KONTO');
  const googleOnly =
    auth.currentUser?.providerData.some(p => p.providerId === 'google.com') &&
    !auth.currentUser?.providerData.some(p => p.providerId === 'password');
  const { changePassword, deleteAccount, error, clearError } = useAuth();
  const { toast, dismiss, showError, showSuccess } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [showPasswords, setShowPasswords] = useState({
    current: false,
    new: false,
    confirm: false,
    delete: false,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const closeDeleteModal = () => {
    if (isLoading) return;
    setShowDeleteModal(false);
    setDeletePassword('');
    setDeleteConfirmText('');
    clearError();
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();

    if (newPassword !== confirmPassword) {
      showError(tr('Nowe hasła nie są identyczne'));
      return;
    }

    if (newPassword.length < 8) {
      showError(tr('Hasło musi mieć co najmniej 8 znaków'));
      return;
    }

    setIsLoading(true);
    clearError();

    try {
      await changePassword(currentPassword, newPassword);
      showSuccess(tr('Hasło zostało zmienione'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      console.error('Błąd podczas zmiany hasła:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleTogglePassword = (
    field: 'current' | 'new' | 'confirm' | 'delete'
  ) => {
    setShowPasswords(prev => ({
      ...prev,
      [field]: !prev[field],
    }));
  };

  const handleDeleteAccount = async () => {
    if (!googleOnly && !deletePassword) {
      showError(tr('Wprowadź hasło aby usunąć konto'));
      return;
    }

    if (deleteConfirmText !== confirmPhrase) {
      showError(tr('Aby potwierdzić, wpisz dokładnie: {{confirmPhrase}}', { confirmPhrase }));
      return;
    }

    setIsLoading(true);
    clearError();

    try {
      await deleteAccount(deletePassword);
      showSuccess(tr('Konto zostało pomyślnie usunięte. Żegnamy!'));
      closeDeleteModal();
    } catch (error) {
      console.error('Błąd podczas usuwania konta:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const getPasswordStrength = (password: string) => {
    if (password.length === 0) return { strength: 0, label: '', color: '' };
    if (password.length < 6)
      return { strength: 25, label: tr('Słabe'), color: 'var(--error)' };
    if (password.length < 8)
      return { strength: 50, label: tr('Średnie'), color: 'var(--secondary)' };
    if (password.length < 12)
      return { strength: 75, label: tr('Dobre'), color: '#10b981' };
    return { strength: 100, label: tr('Bardzo silne'), color: 'var(--success)' };
  };

  const passwordStrength = getPasswordStrength(newPassword);

  return (
    <div className="security-settings">
      <section className="settings-card security-settings__section">
        <SectionHeading
          icon={Lock}
          title={tr('Zmiana hasła')}
          description={
            googleOnly
              ? tr('Hasłem zarządzasz na swoim koncie Google.')
              : tr('Nowe hasło musi mieć co najmniej 8 znaków.')
          }
        />
        {!googleOnly && (
          <form
            onSubmit={handlePasswordChange}
            className="security-settings__form settings-fields"
          >
            <div className="pp-field">
              <label className="pp-label" htmlFor="security-current-password">
                {tr('Obecne hasło')}
              </label>
              <div className="pp-input-wrap">
                <input
                  id="security-current-password"
                  autoComplete="current-password"
                  type={showPasswords.current ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={e => setCurrentPassword(e.target.value)}
                  className="pp-input pp-input--icon-right"
                  required
                />
                <button
                  type="button"
                  className="security-settings__password-toggle"
                  aria-label={
                    showPasswords.current ? tr('Ukryj hasło') : tr('Pokaż hasło')
                  }
                  onClick={() => handleTogglePassword('current')}
                >
                  {showPasswords.current ? (
                    <EyeOff size={20} />
                  ) : (
                    <Eye size={20} />
                  )}
                </button>
              </div>
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="security-new-password">
                {tr('Nowe hasło')}
              </label>
              <div className="pp-input-wrap">
                <input
                  id="security-new-password"
                  autoComplete="new-password"
                  type={showPasswords.new ? 'text' : 'password'}
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className="pp-input pp-input--icon-right"
                  required
                />
                <button
                  type="button"
                  className="security-settings__password-toggle"
                  aria-label={showPasswords.new ? tr('Ukryj hasło') : tr('Pokaż hasło')}
                  onClick={() => handleTogglePassword('new')}
                >
                  {showPasswords.new ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>

              {newPassword && (
                <div className="security-settings__strength">
                  <div className="security-settings__strength-bar">
                    <div
                      className="security-settings__strength-fill"
                      style={{
                        width: `${passwordStrength.strength}%`,
                        backgroundColor: passwordStrength.color,
                      }}
                    />
                  </div>
                  <span
                    className="security-settings__strength-label"
                    style={{ color: passwordStrength.color }}
                  >
                    {passwordStrength.label}
                  </span>
                </div>
              )}
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="security-confirm-password">
                {tr('Potwierdź nowe hasło')}
              </label>
              <div className="pp-input-wrap">
                <input
                  id="security-confirm-password"
                  autoComplete="new-password"
                  type={showPasswords.confirm ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={e => setConfirmPassword(e.target.value)}
                  className="pp-input pp-input--icon-right"
                  required
                />
                <button
                  type="button"
                  className="security-settings__password-toggle"
                  aria-label={
                    showPasswords.confirm ? tr('Ukryj hasło') : tr('Pokaż hasło')
                  }
                  onClick={() => handleTogglePassword('confirm')}
                >
                  {showPasswords.confirm ? (
                    <EyeOff size={20} />
                  ) : (
                    <Eye size={20} />
                  )}
                </button>
              </div>

              {confirmPassword && newPassword !== confirmPassword && (
                <span className="pp-field-error">{tr('Hasła nie są identyczne')}</span>
              )}
            </div>

            {error && !showDeleteModal && (
              <p role="alert" className="pp-field-error">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="pp-btn pp-btn--primary security-settings__save-btn"
              disabled={
                isLoading ||
                !currentPassword ||
                !newPassword ||
                !confirmPassword ||
                newPassword !== confirmPassword
              }
            >
              {isLoading ? (
                tr('Zapisywanie…')
              ) : (
                <>
                  <Key size={16} />
                  {tr('Zmień hasło')}
                </>
              )}
            </button>
          </form>
        )}
      </section>

      <section className="settings-card security-settings__danger">
        <SectionHeading
          icon={Trash2}
          title={tr('Usunięcie konta')}
          description={tr('Tej operacji nie można cofnąć.')}
        />
        <p>{tr('Razem z kontem usuniesz')}</p>
        <ul>
          <li>{tr('wszystkie wydarzenia i ich dane,')}</li>
          <li>{tr('listy gości i odpowiedzi RSVP,')}</li>
          <li>{tr('historię aktywności,')}</li>
          <li>{tr('ustawienia i preferencje.')}</li>
        </ul>
        <button
          type="button"
          className="pp-btn security-settings__delete-trigger"
          onClick={() => setShowDeleteModal(true)}
          disabled={isLoading}
        >
          <Trash2 size={16} aria-hidden="true" />
          {tr('Usuń konto')}
        </button>
      </section>

      <Modal
        open={showDeleteModal}
        onClose={closeDeleteModal}
        title={tr('Potwierdź usunięcie konta')}
        size="sm"
        icon={<AlertTriangle size={24} />}
        iconVariant="danger"
        closeDisabled={isLoading}
        footer={
          <>
            <button
              type="button"
              className="pp-btn pp-btn--outline"
              onClick={closeDeleteModal}
              disabled={isLoading}
            >
              {tr('Anuluj')}
            </button>
            <button
              type="button"
              className="pp-btn pp-btn--danger"
              onClick={handleDeleteAccount}
              disabled={
                isLoading ||
                (!googleOnly && !deletePassword) ||
                deleteConfirmText !== confirmPhrase
              }
            >
              {isLoading ? tr('Usuwanie...') : tr('Usuń konto')}
            </button>
          </>
        }
      >
        <div className="security-settings__final-warning">
          <AlertTriangle size={24} />
          <p>
            <strong>{tr('Ostatnie ostrzeżenie!')}</strong>
            <br />
            {tr('Po usunięciu konta rozpocznie się usuwanie danych. Historia rozliczeń pozostanie bez powiązania z kontem.')}
          </p>
        </div>

        {error && <Feedback type="error">{error}</Feedback>}

        {googleOnly ? (
          <p>{tr('Potwierdzisz usunięcie konta w oknie Google.')}</p>
        ) : (
          <div className="pp-field">
            <label className="pp-label" htmlFor="delete-password">
              {tr('Wprowadź swoje hasło')}
            </label>
            <div className="pp-input-wrap">
              <input
                id="delete-password"
                autoComplete="current-password"
                type={showPasswords.delete ? 'text' : 'password'}
                value={deletePassword}
                onChange={e => setDeletePassword(e.target.value)}
                className="pp-input pp-input--icon-right"
                placeholder={tr('Twoje hasło')}
                disabled={isLoading}
              />
              <button
                type="button"
                className="security-settings__password-toggle"
                aria-label={
                  showPasswords.delete ? tr('Ukryj hasło') : tr('Pokaż hasło')
                }
                onClick={() => handleTogglePassword('delete')}
              >
                {showPasswords.delete ? (
                  <EyeOff size={20} />
                ) : (
                  <Eye size={20} />
                )}
              </button>
            </div>
          </div>
        )}

        <div className="pp-field">
          <label className="pp-label" htmlFor="delete-confirmation">
            {tr('Wpisz')} <strong>{confirmPhrase}</strong>{tr(', aby potwierdzić')}
          </label>
          <input
            type="text"
            id="delete-confirmation"
            value={deleteConfirmText}
            onChange={e => setDeleteConfirmText(e.target.value)}
            className="pp-input"
            placeholder={confirmPhrase}
            disabled={isLoading}
            autoComplete="off"
          />
        </div>
      </Modal>

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={dismiss} />
      )}
    </div>
  );
};

export default SecuritySettings;
