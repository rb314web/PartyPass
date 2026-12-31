import { tr } from '../../../../i18n/tr';
import { Feedback } from '../../../common/Toast/Toast';
import { validateContact } from '../contactValidation';
// components/dashboard/Contacts/AddContact/AddContact.tsx
import React, { useState } from 'react';
import { Tag, X, UserPlus } from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import { ContactService } from '../../../../services/firebase/contactService';
import { CreateContactData } from '../../../../types';
import {
  getPlanLimits,
  PlanType,
} from '../../../../services/firebase/planLimitsService';
import Modal from '../../../common/Modal/Modal';
import '../ContactDialogs.scss';
import '../ContactForm.scss';
import './AddContact.scss';

interface AddContactProps {
  open: boolean;
  onClose: () => void;
  onContactAdded?: (contact: any) => void;
}

const AddContact: React.FC<AddContactProps> = ({
  open,
  onClose,
  onContactAdded,
}) => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newTag, setNewTag] = useState('');

  const [formData, setFormData] = useState<CreateContactData>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    dietaryRestrictions: '',
    notes: '',
    tags: [],
  });

  const handleInputChange =
    (field: keyof CreateContactData) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFormData(prev => ({
        ...prev,
        [field]: event.target.value,
      }));
      setError(null);
    };

  const handleAddTag = () => {
    if (newTag.trim() && !formData.tags?.includes(newTag.trim())) {
      setFormData(prev => ({
        ...prev,
        tags: [...(prev.tags || []), newTag.trim()],
      }));
      setNewTag('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setFormData(prev => ({
      ...prev,
      tags: prev.tags?.filter(tag => tag !== tagToRemove) || [],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!user) {
      setError(tr('Musisz być zalogowany'));
      return;
    }

    const issue = validateContact(formData);
    if (issue) {
      setError(issue);
      return;
    }
    if (newTag.trim()) {
      setError(tr('Dodaj wpisany tag lub wyczyść pole tagu.'));
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const limit = getPlanLimits(user.planType as PlanType).contacts;
      if (
        Number.isFinite(limit) &&
        (await ContactService.getContactCount(user.id)) >= limit
      ) {
        setError(tr('Osiągnięto limit kontaktów w planie.'));
        return;
      }
      // Sprawdź czy email już istnieje
      const emailExists = await ContactService.checkEmailExists(
        user.id,
        formData.email.trim().toLowerCase()
      );
      if (emailExists) {
        setError(tr('Kontakt z tym adresem email już istnieje'));
        setLoading(false);
        return;
      }

      const contact = await ContactService.createContact(user.id, {
        ...formData,
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone?.trim() || undefined,
        dietaryRestrictions: formData.dietaryRestrictions?.trim() || undefined,
        notes: formData.notes?.trim() || undefined,
        tags: formData.tags?.filter(tag => tag.trim()) || [],
      });

      // Reset form
      setFormData({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        dietaryRestrictions: '',
        notes: '',
        tags: [],
      });

      onContactAdded?.(contact);
      onClose();
    } catch (error: any) {
      console.error('Error creating contact:', error);
      setError(error.message || tr('Wystąpił błąd podczas tworzenia kontaktu'));
    } finally {
      setLoading(false);
    }
  };

  const initial: Partial<typeof formData> | undefined = undefined;
  const dirty =
    !!newTag.trim() ||
    Object.keys(formData).some(key => {
      const field = key as keyof typeof formData;
      const empty = field === 'tags' ? [] : '';
      return (
        JSON.stringify(formData[field] ?? empty) !==
        JSON.stringify(initial?.[field] ?? empty)
      );
    });
  const handleClose = () => {
    if (!loading && (!dirty || window.confirm(tr('Odrzucić niezapisane zmiany?'))))
      onClose();
  };

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={tr('Dodaj nowy kontakt')}
      icon={<UserPlus size={24} />}
      size="lg"
      closeDisabled={loading}
      footer={
        <>
          <button
            type="button"
            className="pp-btn pp-btn--outline"
            onClick={handleClose}
            disabled={loading}
          >
            {tr('Anuluj')}
          </button>
          <button
            type="submit"
            form="add-contact-form"
            className="pp-btn pp-btn--primary"
            disabled={loading}
          >
            {loading ? tr('Zapisywanie...') : tr('Dodaj kontakt')}
          </button>
        </>
      }
    >
      <form
        id="add-contact-form"
        onSubmit={handleSubmit}
        className="add-contact-modal"
      >
        <div className="contact-form__content">
          {error && (
            <Feedback type="error">{error}</Feedback>
          )}

          <div className="contact-form__contact-preview">
            <div className="contact-form__avatar">
              {!formData.firstName && !formData.lastName ? (
                <UserPlus size={21} />
              ) : (
                formData.firstName?.[0]
              )}
              {formData.lastName?.[0]}
            </div>
            <div className="contact-form__preview-info">
              <div className="contact-form__preview-name">
                {[formData.firstName, formData.lastName]
                  .filter(Boolean)
                  .join(' ') || tr('Nowy kontakt')}
              </div>
              <div className="contact-form__preview-email">
                {formData.email || tr('Wpisz dane kontaktu poniżej')}
              </div>
            </div>
          </div>

          <div className="contact-form__fields">
            <div className="contact-form__row">
              <div className="pp-field">
                <label
                  className="pp-label"
                  htmlFor="add-contact-modal-firstName"
                >
                  {tr('Imię')} <span className="contact-form__required">*</span>
                </label>
                <input
                  id="add-contact-modal-firstName"
                  type="text"
                  className="pp-input"
                  value={formData.firstName}
                  onChange={handleInputChange('firstName')}
                  required
                  disabled={loading}
                  placeholder={tr('Wprowadź imię')}
                />
              </div>
              <div className="pp-field">
                <label
                  className="pp-label"
                  htmlFor="add-contact-modal-lastName"
                >
                  {tr('Nazwisko')} <span className="contact-form__required">*</span>
                </label>
                <input
                  id="add-contact-modal-lastName"
                  type="text"
                  className="pp-input"
                  value={formData.lastName}
                  onChange={handleInputChange('lastName')}
                  required
                  disabled={loading}
                  placeholder={tr('Wprowadź nazwisko')}
                />
              </div>
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="add-contact-modal-email">
                {tr('E-mail')} <span className="contact-form__required">*</span>
              </label>
              <input
                id="add-contact-modal-email"
                type="email"
                className="pp-input"
                value={formData.email}
                onChange={handleInputChange('email')}
                required
                disabled={loading}
                placeholder={tr('np. anna@example.com')}
              />
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="add-contact-modal-phone">
                {tr('Telefon')}
              </label>
              <input
                id="add-contact-modal-phone"
                type="tel"
                className="pp-input"
                value={formData.phone}
                onChange={handleInputChange('phone')}
                disabled={loading}
                placeholder={tr('np. +48 500 123 456')}
              />
            </div>

            <div className="pp-field">
              <label
                className="pp-label"
                htmlFor="add-contact-modal-dietaryRestrictions"
              >
                {tr('Preferencje dietetyczne')}
              </label>
              <textarea
                id="add-contact-modal-dietaryRestrictions"
                className="pp-textarea"
                value={formData.dietaryRestrictions}
                onChange={handleInputChange('dietaryRestrictions')}
                disabled={loading}
                placeholder={tr('Np. dieta wegetariańska')}
                rows={2}
              />
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="add-contact-modal-notes">
                {tr('Notatki')}
              </label>
              <textarea
                id="add-contact-modal-notes"
                className="pp-textarea"
                value={formData.notes}
                onChange={handleInputChange('notes')}
                disabled={loading}
                placeholder={tr('Dodaj notatki...')}
                rows={2}
              />
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="add-contact-modal-tag">
                {tr('Tagi')}
              </label>

              <div className="contact-form__tag-container">
                <div className="contact-form__tag-input">
                  <input
                    id="add-contact-modal-tag"
                    type="text"
                    className="pp-input"
                    value={newTag}
                    onChange={e => setNewTag(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    disabled={loading}
                    placeholder={tr('Dodaj tag')}
                  />
                  <button
                    type="button"
                    className="pp-btn pp-btn--outline contact-form__tag-add-btn"
                    onClick={handleAddTag}
                    disabled={loading || !newTag.trim()}
                  >
                    <Tag size={16} /> {tr('Dodaj')}
                  </button>
                </div>

                <div className="contact-form__tags">
                  {formData.tags &&
                    formData.tags.length > 0 &&
                    formData.tags.map((tag, index) => (
                      <div key={index} className="contact-form__tag">
                        <span>{tag}</span>
                        <button
                          type="button"
                          aria-label={tr('Usuń tag {{tag}}', { tag })}
                          onClick={() => handleRemoveTag(tag)}
                          className="contact-form__tag-remove"
                          disabled={loading}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    </Modal>
  );
};

export default AddContact;
