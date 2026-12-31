import { tr } from '../../../../i18n/tr';
import { Feedback } from '../../../common/Toast/Toast';
import { validateContact } from '../contactValidation';
// components/dashboard/Contacts/EditContactModal/EditContactModal.tsx
import React, { useState, useEffect } from 'react';
import { User, Tag, X } from 'lucide-react';
import { ContactService } from '../../../../services/firebase/contactService';
import { Contact, UpdateContactData } from '../../../../types';
import Modal from '../../../common/Modal/Modal';
import '../ContactDialogs.scss';
import '../ContactForm.scss';
import './EditContactModal.scss';

interface EditContactModalProps {
  open: boolean;
  contact: Contact | null;
  onClose: () => void;
  onContactUpdated?: (contact: Contact) => void;
}

const EditContactModal: React.FC<EditContactModalProps> = ({
  open,
  contact,
  onClose,
  onContactUpdated,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previousDetails = React.useRef<UpdateContactData>({});
  const [keepPartner, setKeepPartner] = useState(false);
  const [identity, setIdentity] = useState<'same' | 'new' | ''>('');
  const [newTag, setNewTag] = useState('');

  const [formData, setFormData] = useState<UpdateContactData>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    dietaryRestrictions: '',
    notes: '',
    tags: [],
  });

  useEffect(() => {
    if (contact) {
      setIdentity('');
      setKeepPartner(false);
      setFormData({
        firstName: contact.firstName || '',
        lastName: contact.lastName || '',
        email: contact.email || '',
        phone: contact.phone || '',
        dietaryRestrictions: contact.dietaryRestrictions || '',
        notes: contact.notes || '',
        tags: contact.tags || [],
      });
      setError(null);
    }
  }, [contact]);

  const handleInputChange =
    (field: keyof UpdateContactData) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (field === 'email') {
        setIdentity('');
        setKeepPartner(false);
      }
      setFormData(prev => ({
        ...prev,
        ...(field === 'email' && identity === 'new'
          ? previousDetails.current
          : {}),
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

    if (!contact) {
      setError(tr('Brak danych kontaktu'));
      return;
    }

    if (emailChanged && !identity) return;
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
      // Sprawdź czy email już istnieje (z wyłączeniem aktualnego kontaktu)
      const emailExists = await ContactService.checkEmailExists(
        contact.userId,
        formData.email!.trim().toLowerCase(),
        contact.id
      );

      if (emailExists) {
        setError(tr('Kontakt z tym adresem email już istnieje'));
        setLoading(false);
        return;
      }

      const updatedContact = await ContactService.updateContact(
        contact.id,
        {
          ...formData,
          firstName: formData.firstName!.trim(),
          lastName: formData.lastName!.trim(),
          email: formData.email!.trim().toLowerCase(),
          phone: formData.phone?.trim() || '',
          dietaryRestrictions: formData.dietaryRestrictions?.trim() || '',
          notes: formData.notes?.trim() || '',
          tags: formData.tags?.filter(tag => tag.trim()) || [],
        },
        (contact.updatedAt ?? contact.createdAt).getTime(),
        emailChanged ? identity === 'same' : undefined,
        identity === 'new' && keepPartner
      );
      onContactUpdated?.(updatedContact);
      onClose();
    } catch (error: any) {
      console.error('Error updating contact:', error);
      setError(error.message || tr('Wystąpił błąd podczas aktualizacji kontaktu'));
    } finally {
      setLoading(false);
    }
  };

  const initial: Partial<typeof formData> | undefined = contact ?? undefined;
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

  if (!open || !contact) return null;
  const emailChanged =
    formData.email?.trim().toLowerCase() !==
    (contact.email || '').trim().toLowerCase();
  const chooseIdentity = (choice: 'new' | 'same') => {
    setIdentity(choice);
    setKeepPartner(false);
    if (choice === 'same' && identity !== 'new') return;
    setNewTag('');
    if (choice === 'new') {
      const { phone, notes, dietaryRestrictions, tags } = formData;
      previousDetails.current = { phone, notes, dietaryRestrictions, tags };
      setFormData(prev => ({
        ...prev,
        phone: '',
        notes: '',
        dietaryRestrictions: '',
        tags: [],
      }));
    } else {
      setFormData(prev => ({ ...prev, ...previousDetails.current }));
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={tr('Edytuj kontakt')}
      icon={<User size={24} />}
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
            form="edit-contact-form"
            className="pp-btn pp-btn--primary"
            disabled={loading || !dirty || (emailChanged && !identity)}
          >
            {loading ? tr('Zapisywanie...') : tr('Zapisz zmiany')}
          </button>
        </>
      }
    >
      <form
        id="edit-contact-form"
        onSubmit={handleSubmit}
        className="edit-contact-modal"
      >
        <div className="contact-form__content">
          {error && <Feedback type="error">{error}</Feedback>}

          <div className="contact-form__contact-preview">
            <div className="contact-form__avatar">
              {formData.firstName?.[0] || contact.firstName[0]}
              {formData.lastName?.[0] || contact.lastName[0]}
            </div>
            <div className="contact-form__preview-info">
              <div className="contact-form__preview-name">
                {formData.firstName || contact.firstName}{' '}
                {formData.lastName || contact.lastName}
              </div>
              <div className="contact-form__preview-email">
                {formData.email || contact.email}
              </div>
            </div>
          </div>

          <div className="contact-form__fields">
            <div className="contact-form__row">
              <div className="pp-field">
                <label
                  className="pp-label"
                  htmlFor="edit-contact-modal-firstName"
                >
                  {tr('Imię')} <span className="contact-form__required">*</span>
                </label>
                <input
                  id="edit-contact-modal-firstName"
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
                  htmlFor="edit-contact-modal-lastName"
                >
                  {tr('Nazwisko')} <span className="contact-form__required">*</span>
                </label>
                <input
                  id="edit-contact-modal-lastName"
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
              <label className="pp-label" htmlFor="edit-contact-modal-email">
                {tr('E-mail')} <span className="contact-form__required">*</span>
              </label>
              <input
                id="edit-contact-modal-email"
                type="email"
                className="pp-input"
                value={formData.email}
                onChange={handleInputChange('email')}
                required
                disabled={loading}
                placeholder={tr('np. anna@example.com')}
              />
              {emailChanged && (
                <p role="status">
                  {tr('Zmiana adresu unieważni dotychczasowe linki RSVP. Wyślij nowe zaproszenia.')}
                </p>
              )}
              {emailChanged && (
                <fieldset className="pp-field">
                  <legend>{tr('Czy to nadal ta sama osoba?')}</legend>
                  <label>
                    <input
                      type="radio"
                      name="identity"
                      required
                      checked={identity === 'same'}
                      onChange={() => chooseIdentity('same')}
                    />
                    {tr('Tak, poprawiam dane i zachowuję odpowiedzi.')}
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="identity"
                      required
                      checked={identity === 'new'}
                      onChange={() => chooseIdentity('new')}
                    />
                    {tr('Nie, zmieniam adresata. Aktywne zaproszenia wrócą do statusu „Oczekuje”. Historia udziału pozostanie przy poprzedniej osobie.')}
                  </label>
                  {identity === 'new' && (
                    <>
                      <p>
                        {tr('Wpisz sprawdzony telefon i dane nowej osoby. Domyślnie każde aktywne zaproszenie otrzyma jedno miejsce. O zachowaniu drugiej osoby decyduje aktualny typ zaproszenia.')}
                      </p>
                      <label>
                        <input
                          type="checkbox"
                          checked={keepPartner}
                          onChange={e => setKeepPartner(e.target.checked)}
                        />
                        {tr('Zachowaj drugą osobę bez jej diety we wszystkich parach, także gdy organizator zmienił zaproszenie z osobą towarzyszącą na parę. Pozostałe osoby towarzyszące zostaną usunięte.')}
                      </label>
                    </>
                  )}
                </fieldset>
              )}
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="edit-contact-modal-phone">
                {tr('Telefon')}
              </label>
              <input
                id="edit-contact-modal-phone"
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
                htmlFor="edit-contact-modal-dietaryRestrictions"
              >
                {tr('Preferencje dietetyczne')}
              </label>
              <textarea
                id="edit-contact-modal-dietaryRestrictions"
                className="pp-textarea"
                value={formData.dietaryRestrictions}
                onChange={handleInputChange('dietaryRestrictions')}
                disabled={loading}
                placeholder={tr('Np. dieta wegetariańska')}
                rows={2}
              />
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="edit-contact-modal-notes">
                {tr('Notatki')}
              </label>
              <textarea
                id="edit-contact-modal-notes"
                className="pp-textarea"
                value={formData.notes}
                onChange={handleInputChange('notes')}
                disabled={loading}
                placeholder={tr('Dodaj notatki...')}
                rows={2}
              />
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="edit-contact-modal-tag">
                {tr('Tagi')}
              </label>

              <div className="contact-form__tag-container">
                <div className="contact-form__tag-input">
                  <input
                    id="edit-contact-modal-tag"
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

export default EditContactModal;
