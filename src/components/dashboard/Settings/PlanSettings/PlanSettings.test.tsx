import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import payments from '../../../../services/autopayService';
import { ContactService } from '../../../../services/firebase/contactService';
import { EventService } from '../../../../services/firebase/eventService';
import type { Event, User } from '../../../../types';
import PlanSettings from './PlanSettings';

const account: { user: Partial<User> } = { user: {} };

vi.mock('../../../../hooks/useAuth', () => ({ useAuth: () => account }));
vi.mock('../../../../config/firebase', () => ({ auth: {} }));
vi.mock('../../../../config/firestore', () => ({ db: {} }));
vi.mock('../../../../services/notificationService', () => ({
  notificationService: {},
}));
vi.mock('../../../../services/autopayService', () => ({
  default: {
    isConfigured: vi.fn(() => true),
    history: vi.fn(async () => []),
    checkout: vi.fn(),
  },
}));

function renderPlan(overrides: Partial<User> = {}) {
  account.user = { id: 'organizer', planType: 'starter', ...overrides };
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: Infinity },
    },
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PlanSettings />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { user: userEvent.setup() };
}

beforeEach(() => {
  vi.mocked(payments.isConfigured).mockReturnValue(true);
  vi.spyOn(EventService, 'getDashboardEvents').mockResolvedValue([
    { guestCount: 7, status: 'active' } as Event,
    { guestCount: 3, status: 'completed' } as Event,
  ]);
  vi.spyOn(ContactService, 'getContactCount').mockResolvedValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('shows usage across all events and retries only the missing count', async () => {
  vi.mocked(ContactService.getContactCount).mockRejectedValueOnce(new Error());
  const { user } = renderPlan();
  await screen.findByRole('alert');
  expect(
    await screen.findByRole('meter', { name: 'Wydarzenia' })
  ).toHaveAttribute('aria-valuetext', '2 z 1');
  expect(screen.getByRole('meter', { name: /Miejsca/ })).toHaveAttribute(
    'aria-valuetext',
    '10 z 10'
  );
  expect(screen.queryByRole('meter', { name: 'Kontakty' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
  expect(
    await screen.findByRole('meter', { name: 'Kontakty' })
  ).toHaveAttribute('aria-valuetext', '0 z 50');
  expect(EventService.getDashboardEvents).toHaveBeenCalledTimes(1);
});

it('preserves the billing period between tabs and buys the chosen plan', async () => {
  const { user } = renderPlan({ requestedPlan: 'pro' });
  expect(screen.getByText(/Przy rejestracji/)).toHaveTextContent('Pro');
  await user.click(screen.getByRole('button', { name: 'Porównaj plany' }));
  expect(
    screen.getByRole('tab', { name: 'Porównaj plany', selected: true })
  ).toHaveFocus();
  expect(screen.getByRole('article', { name: 'Pro' })).toHaveTextContent(
    '29 PLN/miesiąc'
  );
  await user.click(screen.getByRole('button', { name: /Rocznie/ }));
  screen.getByRole('tab', { name: 'Porównaj plany' }).focus();
  await user.keyboard('{Home}');
  expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Twój plan');
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('article', { name: 'Pro' })).toHaveTextContent(
    '290 PLN/rok'
  );
  await user.click(screen.getByRole('button', { name: 'Kup plan Pro' }));
  expect(payments.checkout).toHaveBeenCalledWith('pro', 'yearly');
});

it('displays unlimited usage, paid-through date and payment history for Enterprise', async () => {
  vi.mocked(payments.history).mockResolvedValueOnce([
    {
      id: 'order',
      amount: '99.00',
      currency: 'PLN',
      created_at: new Date(2026, 9, 1).getTime(),
      plan: 'enterprise',
      status: 'confirmed',
    },
  ]);
  const { user } = renderPlan({
    planType: 'enterprise',
    paidUntil: new Date(2026, 10, 1),
  });
  expect(screen.getByText('Opłacony do 1.11.2026')).toBeVisible();
  const table = await screen.findByRole('table', {
    name: 'Historia płatności',
  });
  expect(within(table).getByText('Opłacone')).toBeVisible();
  expect(await screen.findAllByText(/Bez limitu/)).toHaveLength(3);
  expect(screen.queryByRole('meter')).toBeNull();
  await user.click(screen.getByRole('tab', { name: 'Porównaj plany' }));
  expect(screen.getByRole('button', { name: 'Aktualny plan' })).toBeDisabled();
  for (const button of screen.getAllByRole('button', {
    name: 'Zmiana niedostępna',
  })) {
    expect(button).toBeDisabled();
  }
});

it('offers contact instead of checkout when payments are unavailable', async () => {
  vi.mocked(payments.isConfigured).mockReturnValue(false);
  const { user } = renderPlan();
  await user.click(screen.getByRole('tab', { name: 'Porównaj plany' }));
  expect(
    screen.getByText(/Zakup online nie jest jeszcze dostępny/)
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: /Kup plan/ })).not.toBeInTheDocument();
  const links = screen.getAllByRole('link', { name: 'Napisz do nas' });
  expect(links).toHaveLength(2);
  for (const link of links) expect(link).toHaveAttribute('href', '/dashboard/contact-us');
});

it('shows the reference and contact path for an order under review', async () => {
  vi.mocked(payments.history).mockResolvedValueOnce([{
    id:'order42',created_at:Date.now(),amount:'29.00',currency:'PLN',plan:'pro',status:'review',
  }]);
  const { user } = renderPlan();
  expect(await screen.findByText('Wymaga weryfikacji')).toBeVisible();
  expect(screen.getByText('Zamówienie order42')).toBeVisible();
  expect(screen.getByRole('link',{name:'Napisz do obsługi'})).toHaveAttribute('href',expect.stringContaining('order42'));
  await user.click(screen.getByRole('tab',{name:'Porównaj plany'}));
  expect(screen.getByRole('button',{name:'Kup plan Pro'})).toBeDisabled();
});
