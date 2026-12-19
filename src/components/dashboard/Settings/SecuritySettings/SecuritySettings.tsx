// components/dashboard/Settings/SecuritySettings/SecuritySettings.tsx
import React, { useState } from 'react';
import {
  Shield,
  Lock,
  Key,
  Eye,
  EyeOff,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import { auth } from '../../../../config/firebase';
import { useAuth } from '../../../../hooks/useAuth';
import Toast from '../../../common/Toast/Toast';
import Modal from '../../../common/Modal/Modal';
import PageHeader from '../../../common/PageHeader/PageHeader';
import { useToast } from '../../../../hooks/useToast';
import './SecuritySettings.scss';

const DELETE_CONFIRM_PHRASE = 'USUŃ KONTO';

const SecuritySettings: React.FC = () => {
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
      showError('Nowe hasła nie są identyczne');
      return;
    }

    if (newPassword.length < 8) {
      showError('Hasło musi mieć co najmniej 8 znaków');
      return;
    }

    setIsLoading(true);
    clearError();

    try {
      await changePassword(currentPassword, newPassword);
      showSuccess('Hasło zostało zmienione');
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
      showError('Wprowadź hasło aby usunąć konto');
      return;
    }

    if (deleteConfirmText !== DELETE_CONFIRM_PHRASE) {
      showError(`Aby potwierdzić, wpisz dokładnie: ${DELETE_CONFIRM_PHRASE}`);
      return;
    }

    setIsLoading(true);
    clearError();

    try {
      await deleteAccount(deletePassword);
      showSuccess('Konto zostało pomyślnie usunięte. Żegnamy!');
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
      return { strength: 25, label: 'Słabe', color: 'var(--error)' };
    if (password.length < 8)
      return { strength: 50, label: 'Średnie', color: 'var(--secondary)' };
    if (password.length < 12)
      return { strength: 75, label: 'Dobre', color: '#10b981' };
    return { strength: 100, label: 'Bardzo silne', color: 'var(--success)' };
  };

  const passwordStrength = getPasswordStrength(newPassword);

  return (
    <div className="security-settings">
      <PageHeader
        title="Bezpieczeństwo"
        subtitle="Zarządzaj hasłem i kontem"
        icon={Shield}
        className="security-settings__page-header"
      />

      {googleOnly ? (
        <p>Hasłem zarządzasz na swoim koncie Google.</p>
      ) : (
        <div className="security-settings__section">
          <div className="security-settings__section-header">
            <div className="security-settings__section-icon">
              <Lock size={20} />
            </div>
            <div>
              <h3>Zmiana hasła</h3>
              <p>Nowe hasło musi mieć co najmniej 8 znaków.</p>
            </div>
          </div>

          <form
            onSubmit={handlePasswordChange}
            className="security-settings__form"
          >
            <div className="pp-field">
              <label className="pp-label" htmlFor="security-current-password">
                Obecne hasło
              </label>
              <div className="pp-input-wrap">
                <input
                  id="security-current-password"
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
                    showPasswords.current ? 'Ukryj hasło' : 'Pokaż hasło'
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
                Nowe hasło
              </label>
              <div className="pp-input-wrap">
                <input
                  id="security-new-password"
                  type={showPasswords.new ? 'text' : 'password'}
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className="pp-input pp-input--icon-right"
                  required
                />
                <button
                  type="button"
                  className="security-settings__password-toggle"
                  aria-label={showPasswords.new ? 'Ukryj hasło' : 'Pokaż hasło'}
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
                Potwierdź nowe hasło
              </label>
              <div className="pp-input-wrap">
                <input
                  id="security-confirm-password"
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
                    showPasswords.confirm ? 'Ukryj hasło' : 'Pokaż hasło'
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
                <span className="pp-field-error">Hasła nie są identyczne</span>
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
                <div className="security-settings__spinner"></div>
              ) : (
                <>
                  <Key size={16} />
                  Zmień hasło
                </>
              )}
            </button>
          </form>
        </div>
      )}
      {/* Delete Account */}
      <div className="security-settings__section security-settings__danger-section">
        <div className="security-settings__section-header">
          <div className="security-settings__section-icon security-settings__danger-icon">
            <Trash2 size={20} />
          </div>
          <div>
            <h3>Usuń konto</h3>
            <p>Trwale usuń swoje konto i dane wydarzeń</p>
          </div>
        </div>

        <div className="security-settings__danger-zone">
          <div className="security-settings__warning">
            <AlertTriangle size={20} />
            <div>
              <strong>Uwaga! Ta operacja jest nieodwracalna.</strong>
              <p>Usunięcie konta spowoduje trwałe usunięcie:</p>
              <ul>
                <li>Wszystkich wydarzeń i ich danych</li>
                <li>Listy gości i RSVP</li>
                <li>Historii aktywności</li>
                <li>Ustawień i preferencji</li>
              </ul>
            </div>
          </div>

          <button
            className="pp-btn pp-btn--danger security-settings__delete-trigger"
            onClick={() => setShowDeleteModal(true)}
            disabled={isLoading}
          >
            <Trash2 size={16} />
            Usuń konto
          </button>
        </div>
      </div>

      <Modal
        open={showDeleteModal}
        onClose={closeDeleteModal}
        title="Potwierdź usunięcie konta"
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
              Anuluj
            </button>
            <button
              type="button"
              className="pp-btn pp-btn--danger"
              onClick={handleDeleteAccount}
              disabled={
                isLoading ||
                (!googleOnly && !deletePassword) ||
                deleteConfirmText !== DELETE_CONFIRM_PHRASE
              }
            >
              {isLoading ? 'Usuwanie...' : 'Usuń konto'}
            </button>
          </>
        }
      >
        <div className="security-settings__final-warning">
          <AlertTriangle size={24} />
          <p>
            <strong>Ostatnie ostrzeżenie!</strong>
            <br />
            Po usunięciu konta rozpocznie się usuwanie danych. Historia
            rozliczeń pozostanie bez powiązania z kontem.
          </p>
        </div>

        {error && (
          <div className="pp-form-alert pp-form-alert--error">{error}</div>
        )}

        {googleOnly ? (
          <p>Potwierdzisz usunięcie konta w oknie Google.</p>
        ) : (
          <div className="pp-field">
            <label className="pp-label">Wprowadź swoje hasło:</label>
            <div className="pp-input-wrap">
              <input
                type={showPasswords.delete ? 'text' : 'password'}
                value={deletePassword}
                onChange={e => setDeletePassword(e.target.value)}
                className="pp-input pp-input--icon-right"
                placeholder="Twoje hasło"
                disabled={isLoading}
              />
              <button
                type="button"
                className="security-settings__password-toggle"
                aria-label={
                  showPasswords.delete ? 'Ukryj hasło' : 'Pokaż hasło'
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
          <label className="pp-label">
            Wpisz <strong>{DELETE_CONFIRM_PHRASE}</strong>, aby potwierdzić:
          </label>
          <input
            type="text"
            value={deleteConfirmText}
            onChange={e => setDeleteConfirmText(e.target.value)}
            className="pp-input"
            placeholder={DELETE_CONFIRM_PHRASE}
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
