import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import PricingPlans from './PricingPlans';
import { paymentsEnabled } from '../../../config/payments';

vi.mock('../../../config/payments', () => ({ paymentsEnabled: vi.fn(() => true) }));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

const mockAuth: { user: { uid: string; planType?: string } | null } = { user: null };

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => mockAuth,
}));

vi.mock('../../../services/landingAnalytics', () => ({
  trackLandingCtaClick: vi.fn(),
  trackLandingPricingSelect: vi.fn(),
}));

describe('PricingPlans', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockAuth.user = null;
  });

  it('renders pricing section with title', () => {
    render(<PricingPlans />);

    expect(screen.getByText('Plany i Ceny')).toBeInTheDocument();
    expect(screen.getByText('idealny dla Ciebie')).toBeInTheDocument();
  });

  it('renders pricing subtitle', () => {
    render(<PricingPlans />);

    expect(
      screen.getByText(/zacznij za darmo — ulepsz plan, gdy twoje wydarzenia rosną/i)
    ).toBeInTheDocument();
  });

  it('renders pricing plans', () => {
    render(<PricingPlans />);

    expect(screen.getByText('Starter')).toBeInTheDocument();
    expect(screen.getByText('Pro')).toBeInTheDocument();
    expect(screen.getByText('Enterprise')).toBeInTheDocument();
  });

  it('renders pricing amounts', () => {
    render(<PricingPlans />);

    expect(screen.getByText('Darmowy')).toBeInTheDocument();
    expect(screen.getByText('29 PLN')).toBeInTheDocument();
    expect(screen.getByText('99 PLN')).toBeInTheDocument();
    expect(screen.getAllByText(/miesiąc/i).length).toBeGreaterThanOrEqual(2);
  });

  it('renders plan features', () => {
    render(<PricingPlans />);

    expect(screen.getByText('1 wydarzenie')).toBeInTheDocument();
    expect(screen.getByText(/do 50 wydarzeń łącznie/i)).toBeInTheDocument();
    expect(screen.getByText(/nieograniczone wydarzenia/i)).toBeInTheDocument();
    expect(screen.getByText(/nieograniczona liczba gości/i)).toBeInTheDocument();
  });

  it('renders CTA buttons', () => {
    render(<PricingPlans />);

    expect(screen.getByRole('button', { name: /rozpocznij za darmo/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /wybierz pro/i }).length).toBe(1);
    expect(screen.getByRole('button', { name: /skontaktuj się/i })).toBeInTheDocument();
  });

  it('navigates to register with selected plan', () => {
    render(<PricingPlans />);

    fireEvent.click(screen.getByRole('button', { name: /rozpocznij za darmo/i }));

    expect(mockNavigate).toHaveBeenCalledWith('/register?plan=starter');
  });

  it('shows yearly prices when yearly billing is selected', () => {
    render(<PricingPlans />);

    fireEvent.click(screen.getByRole('button', { name: /rocznie/i }));

    expect(screen.getByText('≈ 24 PLN')).toBeInTheDocument();
    expect(screen.getByText('≈ 83 PLN')).toBeInTheDocument();
    expect(screen.getByText('290 PLN za rok')).toBeInTheDocument();
    expect(screen.getByText('990 PLN za rok')).toBeInTheDocument();
  });

  it('scrolls to contact section for enterprise plan', () => {
    const contact = document.createElement('section');
    contact.id = 'contact';
    contact.scrollIntoView = vi.fn();
    document.body.appendChild(contact);

    render(<PricingPlans />);
    fireEvent.click(screen.getByRole('button', { name: /skontaktuj się/i }));

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(contact.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    });

    document.body.removeChild(contact);
  });

  it('renders section with accessible title', () => {
    render(<PricingPlans />);

    const section = screen.getByRole('region', { name: /wybierz plan/i });
    expect(section).toHaveAttribute('aria-labelledby', 'pricing-plans-title');
    expect(screen.getByRole('heading', { level: 2, name: /wybierz plan/i })).toHaveAttribute(
      'id',
      'pricing-plans-title'
    );
  });

  it('renders section with proper structure', () => {
    render(<PricingPlans />);

    const section = screen.getByRole('region', { name: /wybierz plan/i });
    expect(section).toHaveAttribute('id', 'pricing');
    expect(section.tagName).toBe('SECTION');
  });

  it('sends signed-in users to plan settings instead of registration', () => {
    mockAuth.user = { uid: 'user-1', planType: 'starter' };
    render(<PricingPlans />);

    expect(screen.getByRole('button', { name: /twój obecny plan/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /wybierz pro/i }));

    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/plan');
  });

  it('sends visitors to the contact form for Pro while online payments are off', () => {
    vi.mocked(paymentsEnabled).mockReturnValue(false);
    const contact = document.createElement('section');
    contact.id = 'contact';
    contact.scrollIntoView = vi.fn();
    document.body.appendChild(contact);

    render(<PricingPlans />);
    expect(screen.queryByRole('button', { name: /wybierz pro/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /napisz do nas/i }));

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(contact.scrollIntoView).toHaveBeenCalled();

    document.body.removeChild(contact);
    vi.mocked(paymentsEnabled).mockReturnValue(true);
  });

  it('stays on the page for enterprise while contact section is still a skeleton', () => {
    const skeleton = document.createElement('section');
    skeleton.id = 'contact';
    skeleton.className = 'landing-section-skeleton';
    skeleton.scrollIntoView = vi.fn();
    document.body.appendChild(skeleton);

    render(<PricingPlans />);
    fireEvent.click(screen.getByRole('button', { name: /skontaktuj się/i }));

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(skeleton.scrollIntoView).toHaveBeenCalled();

    document.body.removeChild(skeleton);
  });
});
