import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { UserSettingsService } from '../../../services/firebase/userSettingsService';
import Settings from './Settings';

const account = {
  user: {
    id: 'organizer',
    firstName: 'Ola',
    lastName: 'Kowalska',
    email: 'ola@example.test',
    planType: 'starter',
  },
  updateProfile: vi.fn(),
};

vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => account }));
vi.mock('../../../services/notificationTriggers', () => ({
  NotificationTriggers: {},
}));

function renderSettings() {
  render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>
  );
  return { user: userEvent.setup() };
}

afterEach(() => {
  vi.restoreAllMocks();
  account.updateProfile.mockClear();
});

it('previews profile edits, resets them and saves the selected preferences', async () => {
  const { user } = renderSettings();
  const firstName = await screen.findByLabelText(/Imię/, {}, { timeout: 5000 });
  expect(screen.queryByLabelText('Język profilu')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Adres e-mail')).toHaveAttribute('readonly');
  await user.clear(firstName);
  await user.type(firstName, 'Alicja');
  expect(
    screen.getByRole('heading', { name: 'Alicja Kowalska' })
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Cofnij zmiany' }));
  expect(firstName).toHaveValue('Ola');
  expect(account.updateProfile).not.toHaveBeenCalled();
  await user.selectOptions(
    screen.getByLabelText('Strefa czasowa'),
    'Asia/Tokyo'
  );
  await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));
  expect(account.updateProfile).toHaveBeenCalledWith(
    expect.objectContaining({ firstName: 'Ola', timezone: 'Asia/Tokyo' })
  );
});

it('navigates with the keyboard and saves email and push responses independently', async () => {
  vi.spyOn(UserSettingsService, 'getUserSettings').mockResolvedValue({
    email: {
      enabled: true,
      rsvpUpdates: true,
      guestResponses: true,
      eventReminders: false,
      eventUpdates: false,
      weeklyDigest: false,
    },
    push: {
      enabled: true,
      rsvpUpdates: true,
      guestResponses: true,
      eventReminders: false,
      browserNotifications: true,
    },
    sms: { enabled: false, urgentOnly: true, eventReminders: false },
    digest: {
      frequency: 'never',
      time: '09:00',
      includeAnalytics: false,
      includeUpcoming: false,
    },
  });
  const save = vi
    .spyOn(UserSettingsService, 'saveUserSettings')
    .mockResolvedValue();
  const { user } = renderSettings();
  await screen.findByLabelText(/Imię/);
  screen.getByRole('tab', { name: 'Profil' }).focus();
  await user.keyboard('{ArrowRight}');
  const email = await screen.findByRole('region', { name: 'E-mail' });
  expect(
    screen.getByRole('tab', { name: 'Powiadomienia', selected: true })
  ).toHaveFocus();
  expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Powiadomienia');
  await user.click(
    within(email).getByRole('checkbox', { name: 'Odpowiedzi gości' })
  );
  await user.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));
  expect(save).toHaveBeenCalledWith(
    'organizer',
    expect.objectContaining({
      email: expect.objectContaining({
        guestResponses: false,
        rsvpUpdates: false,
      }),
      push: expect.objectContaining({ guestResponses: true }),
    })
  );
});
