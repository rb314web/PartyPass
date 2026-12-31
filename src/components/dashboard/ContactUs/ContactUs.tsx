import { tr } from '../../../i18n/tr';
import { Feedback } from '../../common/Toast/Toast';
// components/dashboard/ContactUs/ContactUs.tsx
import React, { useEffect, useState } from 'react';
import {
  Mail,
  MessageSquare,
  Send,
  CheckCircle,
  Clock,
  User,
  HelpCircle,
} from 'lucide-react';
import { useAuth } from '../../../hooks/useAuth';
import PageHeader from '../../common/PageHeader/PageHeader';
import './ContactUs.scss';
import { useDashboardViewMotion } from '../../../hooks/useDashboardViewMotion';

interface ContactFormData {
  name: string;
  email: string;
  subject: string;
  message: string;
  priority: 'low' | 'medium' | 'high';
}

interface ContactInfo {
  icon: React.ComponentType<any>;
  title: string;
  value: string;
  description: string;
}

const ContactUs: React.FC = () => {
  const { user } = useAuth();
  const { className: viewClassName } = useDashboardViewMotion({
    variant: 'shell',
    pageClass: 'contact-us',
  });
  const [formData, setFormData] = useState<ContactFormData>({
    name: '',
    email: '',
    subject: '',
    message: '',
    priority: 'medium',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [errors, setErrors] = useState<Partial<ContactFormData>>({});

  useEffect(() => {
    if (!user) return;
    setFormData(prev => ({
      ...prev,
      name:
        prev.name ||
        `${user.firstName || ''} ${user.lastName || ''}`.trim(),
      email: prev.email || user.email || '',
    }));
  }, [user]);

  const contactInfo: ContactInfo[] = [
    {
      icon: Mail,
      title: tr('Email'),
      value: 'support@partypass.pl',
      description: tr('Odpowiadamy w ciągu 24 godzin'),
    },
  ];

  const priorityOptions = [
    { value: 'low', label: tr('Niski'), color: 'green' },
    { value: 'medium', label: tr('Średni'), color: 'orange' },
    { value: 'high', label: tr('Wysoki'), color: 'red' },
  ];

  const validateForm = (): boolean => {
    const newErrors: Partial<ContactFormData> = {};

    if (!formData.name.trim()) {
      newErrors.name = tr('Imię i nazwisko jest wymagane');
    }

    if (!formData.email.trim()) {
      newErrors.email = tr('Email jest wymagany');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = tr('Nieprawidłowy format email');
    }

    if (!formData.subject.trim()) {
      newErrors.subject = tr('Temat jest wymagany');
    }

    if (!formData.message.trim()) {
      newErrors.message = tr('Wiadomość jest wymagana');
    } else if (formData.message.trim().length < 10) {
      newErrors.message = tr('Wiadomość musi mieć co najmniej 10 znaków');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleInputChange = (field: keyof ContactFormData, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: undefined }));
    }
    if (submitError) {
      setSubmitError('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');

    try {
      const { EmailService } = await import('../../../services/emailService');
      await EmailService.sendContactForm({
        name: formData.name.trim(),
        email: formData.email.trim(),
        subject: formData.subject.trim(),
        message: formData.message.trim(),
        priority: formData.priority,
      });

      setIsSubmitted(true);

      setFormData({
        name: user
          ? `${user.firstName || ''} ${user.lastName || ''}`.trim()
          : '',
        email: user?.email || '',
        subject: '',
        message: '',
        priority: 'medium',
      });
    } catch (error) {
      console.error('Błąd wysyłania formularza:', error);
      setSubmitError(
        tr('Nie udało się wysłać wiadomości. Spróbuj ponownie później lub napisz na support@partypass.pl.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSubmitted) {
    return (
      <div className={viewClassName}>
        <div className="contact-us__success">
          <CheckCircle size={64} className="contact-us__success-icon" />
          <h2>{tr('Wiadomość została wysłana!')}</h2>
          <p>{tr('Dziękujemy za kontakt. Odpowiemy w ciągu 24 godzin.')}</p>
          <button
            className="contact-us__success-btn"
            onClick={() => setIsSubmitted(false)}
          >
            {tr('Wyślij kolejną wiadomość')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={viewClassName}>
      <PageHeader
        title={tr('Skontaktuj się z nami')}
        subtitle={tr('Masz pytania? Potrzebujesz pomocy? Jesteśmy tutaj dla Ciebie!')}
        icon={HelpCircle}
        className="contact-us__header"
      />

      <div className="contact-us__content">
        {/* Contact Information */}
        <div className="contact-us__info">
          <h2>{tr('Informacje kontaktowe')}</h2>
          <div className="contact-us__info-grid">
            {contactInfo.map((info, index) => (
              <div key={index} className="contact-us__info-item">
                <div className="contact-us__info-icon">
                  <info.icon size={24} />
                </div>
                <div className="contact-us__info-content">
                  <h3>{info.title}</h3>
                  <p className="contact-us__info-value">{info.value}</p>
                  <p className="contact-us__info-description">
                    {info.description}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="contact-us__hours">
            <Clock size={20} />
            <div>
              <h3>{tr('Godziny wsparcia')}</h3>
              <p>{tr('Poniedziałek - Piątek: 9:00 - 17:00')}</p>
              <p>{tr('Sobota - Niedziela: 10:00 - 15:00')}</p>
            </div>
          </div>
        </div>

        {/* Contact Form */}
        <div className="contact-us__form-container">
          <h2>{tr('Napisz do nas')}</h2>
          <form className="contact-us__form" onSubmit={handleSubmit}>
            <div className="pp-field">
              <label className="pp-label" htmlFor="name">
                <User size={16} />
                {tr('Imię i nazwisko *')}
              </label>
              <input
                type="text"
                id="name"
                value={formData.name}
                onChange={e => handleInputChange('name', e.target.value)}
                className={`pp-input${errors.name ? ' pp-input--error' : ''}`}
                placeholder={tr('Wprowadź swoje imię i nazwisko')}
              />
              {errors.name && (
                <span className="pp-field-error">{errors.name}</span>
              )}
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="email">
                <Mail size={16} />
                {tr('Email *')}
              </label>
              <input
                type="email"
                id="email"
                value={formData.email}
                onChange={e => handleInputChange('email', e.target.value)}
                className={`pp-input${errors.email ? ' pp-input--error' : ''}`}
                placeholder={tr('twoj@email.com')}
              />
              {errors.email && (
                <span className="pp-field-error">{errors.email}</span>
              )}
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="priority">
                {tr('Priorytet')}
              </label>
              <select
                id="priority"
                value={formData.priority}
                onChange={e =>
                  handleInputChange(
                    'priority',
                    e.target.value as ContactFormData['priority']
                  )
                }
                className="pp-select"
              >
                {priorityOptions.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="subject">
                <MessageSquare size={16} />
                {tr('Temat *')}
              </label>
              <input
                type="text"
                id="subject"
                value={formData.subject}
                onChange={e => handleInputChange('subject', e.target.value)}
                className={`pp-input${errors.subject ? ' pp-input--error' : ''}`}
                placeholder={tr('O czym chcesz porozmawiać?')}
              />
              {errors.subject && (
                <span className="pp-field-error">{errors.subject}</span>
              )}
            </div>

            <div className="pp-field">
              <label className="pp-label" htmlFor="message">
                {tr('Wiadomość *')}
              </label>
              <textarea
                id="message"
                value={formData.message}
                onChange={e => handleInputChange('message', e.target.value)}
                className={`pp-textarea${errors.message ? ' pp-input--error' : ''}`}
                placeholder={tr('Opisz swoje pytanie lub problem...')}
                rows={6}
              />
              {errors.message && (
                <span className="pp-field-error">{errors.message}</span>
              )}
              <div className="contact-us__char-count">
                {formData.message.length}/500
              </div>
            </div>

            {submitError && (
              <Feedback type="error">{submitError}</Feedback>
            )}

            <button
              type="submit"
              className="pp-btn pp-btn--primary pp-btn--block contact-us__submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <div className="contact-us__spinner" />
                  {tr('Wysyłanie...')}
                </>
              ) : (
                <>
                  <Send size={16} />
                  {tr('Wyślij wiadomość')}
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* FAQ Section */}
      <div className="contact-us__faq">
        <h2>{tr('Często zadawane pytania')}</h2>
        <div className="contact-us__faq-grid">
          <div className="contact-us__faq-item">
            <h3>{tr('Jak mogę odwołać wydarzenie?')}</h3>
            <p>
              {tr('Otwórz wydarzenie i wybierz „Odwołaj”. Goście, którzy otworzą swoje zaproszenie, zobaczą, że jest odwołane, i nie będą mogli odpowiedzieć. Nie wysyłamy im osobnej wiadomości, więc daj im znać samodzielnie.')}
            </p>
          </div>
          <div className="contact-us__faq-item">
            <h3>{tr('Czy mogę edytować wydarzenie po opublikowaniu?')}</h3>
            <p>
              {tr('Tak. Aktualne dane zobaczą goście, którzy otworzą swój link RSVP. O zmianie daty lub miejsca powiadom ich samodzielnie, bo aplikacja nie wysyła takich wiadomości automatycznie.')}
            </p>
          </div>
          <div className="contact-us__faq-item">
            <h3>{tr('Jak dodać nowych gości do wydarzenia?')}</h3>
            <p>
              {tr('Otwórz wydarzenie i w sekcji „Lista gości” wybierz „Dodaj gości”. Wiele osób naraz dodasz do kontaktów z pliku CSV.')}
            </p>
          </div>
          <div className="contact-us__faq-item">
            <h3>{tr('Czy mogę eksportować listę gości?')}</h3>
            <p>
              {tr('Tak. W sekcji „Lista gości” wydarzenia wybierz „Pobierz listę”, aby zapisać plik CSV.')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactUs;
