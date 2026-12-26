// components/dashboard/Settings/ProfileSettings/ProfileSettings.tsx
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  ChevronRight,
  Crown,
  Globe2,
  Link2,
  LockKeyhole,
  Mail,
  Phone,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../../../../hooks/useAuth';
import {
  SectionHeading,
  SettingsActions,
  type SaveStatus,
} from '../SettingsControls';
import './ProfileSettings.scss';

type ProfileFormData = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  company: string;
  website: string;
  bio: string;
  timezone: string;
  language: 'pl' | 'en' | 'de' | 'fr';
};

const ProfileSettings: React.FC = () => {
  const { user, updateProfile } = useAuth();
  const [draft, setDraft] = useState<ProfileFormData | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState('');
  const original: ProfileFormData = {
    firstName: user?.firstName || '',
    lastName: user?.lastName || '',
    email: user?.email || '',
    phone: user?.phoneNumber || '',
    company: user?.company || '',
    website: user?.website || '',
    bio: user?.bio || '',
    timezone: user?.timezone || 'Europe/Warsaw',
    language: (user?.language as ProfileFormData['language']) || 'pl',
  };
  const formData = draft ?? original;

  const handleInputChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => {
    if (saveStatus === 'saving') return;
    const { name, value } = e.target;
    setDraft({ ...formData, [name]: value });
    if (saveStatus === 'saved' || saveStatus === 'error') {
      setSaveStatus('idle');
      setSaveError('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    setSaveStatus('saving');
    setSaveError('');

    try {
      await updateProfile({
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        phoneNumber: formData.phone.trim(),
        company: formData.company.trim(),
        website: formData.website.trim(),
        bio: formData.bio.trim(),
        timezone: formData.timezone,
        language: formData.language,
      });
      setDraft(null);
      setSaveStatus('saved');
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Nie udało się zapisać profilu. Spróbuj ponownie.';
      setSaveError(message);
      setSaveStatus('error');
    }
  };

  const name = [formData.firstName, formData.lastName]
    .map(part => part.trim())
    .join(' ')
    .trim();
  const initials = [formData.firstName, formData.lastName]
    .map(part => part.trim().charAt(0))
    .join('')
    .toLocaleUpperCase();
  const plan = { starter: 'Starter', pro: 'Pro', enterprise: 'Enterprise' }[
    user?.planType || 'starter'
  ];
  const dirty = (Object.keys(formData) as (keyof ProfileFormData)[]).some(
    key => formData[key] !== original[key]
  );

  return (
    <form className="profile-settings" onSubmit={handleSubmit}>
      <section
        className="settings-card settings-summary profile-settings__identity"
        aria-label="Podgląd profilu"
      >
        <div className="settings-summary__avatar" aria-hidden="true">
          {user?.avatar ? (
            <img src={user.avatar} alt="" />
          ) : (
            initials || <UserRound size={30} />
          )}
        </div>
        <h2>{name || user?.displayName || 'Twój profil'}</h2>
        <p>{formData.email}</p>
        <Link to="/dashboard/plan" className="settings-summary__action">
          <Crown size={18} aria-hidden="true" />
          Plan {plan}
          <ChevronRight size={17} aria-hidden="true" />
        </Link>
      </section>

      <section className="settings-card profile-settings__personal">
        <SectionHeading icon={UserRound} title="Dane osobowe" />
        <div className="settings-fields">
          <div className="pp-field">
            <label className="pp-label" htmlFor="firstName">
              Imię *
            </label>
            <input
              id="firstName"
              type="text"
              name="firstName"
              autoComplete="given-name"
              value={formData.firstName}
              onChange={handleInputChange}
              className="pp-input"
              required
            />
          </div>

          <div className="pp-field">
            <label className="pp-label" htmlFor="lastName">
              Nazwisko *
            </label>
            <input
              id="lastName"
              type="text"
              name="lastName"
              autoComplete="family-name"
              value={formData.lastName}
              onChange={handleInputChange}
              className="pp-input"
              required
            />
          </div>

          <div className="pp-field">
            <label className="pp-label" htmlFor="email">
              Adres e-mail
            </label>
            <div
              className="pp-input-wrap"
              title="Adres e-mail przypisany do konta"
            >
              <Mail size={17} className="pp-input-icon" aria-hidden="true" />
              <input
                id="email"
                type="email"
                name="email"
                value={formData.email}
                readOnly
                className="pp-input pp-input--icon-left pp-input--icon-right"
              />
              <LockKeyhole
                size={15}
                className="pp-input-icon pp-input-icon--right"
                aria-hidden="true"
              />
            </div>
          </div>
          {(
            [
              {
                name: 'phone',
                label: 'Telefon',
                type: 'tel',
                autoComplete: 'tel',
                icon: Phone,
                placeholder: '+48 123 456 789',
              },
              {
                name: 'company',
                label: 'Firma',
                type: 'text',
                autoComplete: 'organization',
                icon: Building2,
                placeholder: 'Nazwa firmy',
              },
              {
                name: 'website',
                label: 'Strona internetowa',
                type: 'url',
                autoComplete: 'url',
                icon: Link2,
                placeholder: 'https://example.com',
              },
            ] as const
          ).map(({ name, label, icon: Icon, ...input }) => (
            <div key={name} className="pp-field">
              <label className="pp-label" htmlFor={name}>
                {label}
              </label>
              <div className="pp-input-wrap">
                <Icon size={17} className="pp-input-icon" aria-hidden="true" />
                <input
                  id={name}
                  name={name}
                  {...input}
                  value={formData[name]}
                  onChange={handleInputChange}
                  className="pp-input pp-input--icon-left"
                />
              </div>
            </div>
          ))}
          <div className="pp-field profile-settings__bio">
            <label className="pp-label" htmlFor="bio">
              O mnie
            </label>
            <textarea
              id="bio"
              name="bio"
              value={formData.bio}
              onChange={handleInputChange}
              className="pp-textarea"
              rows={3}
              placeholder="Napisz kilka słów o sobie…"
            />
          </div>
        </div>
      </section>

      <section className="settings-card profile-settings__preferences">
        <SectionHeading icon={Globe2} title="Preferencje" />
        <div className="pp-field">
          <label className="pp-label" htmlFor="timezone">
            Strefa czasowa
          </label>
          <select
            id="timezone"
            name="timezone"
            value={formData.timezone}
            onChange={handleInputChange}
            className="pp-select"
          >
            <option value="Europe/Warsaw">Europa / Warszawa</option>
            <option value="Europe/London">Europa / Londyn</option>
            <option value="America/New_York">Ameryka / Nowy Jork</option>
            <option value="Asia/Tokyo">Azja / Tokio</option>
          </select>
        </div>

        <div className="pp-field">
          <label className="pp-label" htmlFor="language">
            Język profilu
          </label>
          <select
            id="language"
            name="language"
            value={formData.language}
            onChange={handleInputChange}
            className="pp-select"
          >
            <option value="pl">Polski</option>
            <option value="en">English</option>
            <option value="de">Deutsch</option>
            <option value="fr">Français</option>
          </select>
        </div>
      </section>
      <SettingsActions
        status={saveStatus}
        error={saveError}
        success="Zapisano profil."
        dismiss={() => setSaveStatus('idle')}
      >
        {dirty && (
          <button
            type="button"
            className="pp-btn pp-btn--outline"
            disabled={saveStatus === 'saving'}
            onClick={() => {
              setDraft(null);
              setSaveStatus('idle');
            }}
          >
            Cofnij zmiany
          </button>
        )}
      </SettingsActions>
    </form>
  );
};

export default ProfileSettings;
