import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import LandingCta from './LandingCta';

const mockNavigate = vi.fn();

vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

const mockAuth: { user: { uid: string; planType?: string } | null; loading: boolean } = {
  user: null,
  loading: false,
};

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => mockAuth,
}));

vi.mock('../../../services/landingAnalytics', () => ({
  trackLandingCtaClick: vi.fn(),
}));

describe('LandingCta', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockAuth.user = null;
    mockAuth.loading = false;
  });

  it('renders section with accessible title', () => {
    render(<LandingCta />);

    const section = screen.getByRole('region', { name: /zorganizuj następne wydarzenie/i });
    expect(section).toBeInTheDocument();
    expect(section).toHaveAttribute('aria-labelledby', 'landing-cta-title');
    expect(
      screen.getByRole('heading', { level: 2, name: /zorganizuj następne wydarzenie/i })
    ).toHaveAttribute('id', 'landing-cta-title');
  });

  it('renders static dashboard preview', () => {
    render(<LandingCta />);

    expect(screen.getByLabelText(/panel organizatora/i)).toBeInTheDocument();
  });

  it('navigates to starter registration', () => {
    render(<LandingCta />);

    fireEvent.click(screen.getByRole('button', { name: /załóż darmowe konto/i }));

    expect(mockNavigate).toHaveBeenCalledWith('/register?plan=starter');
  });

  it('shows dashboard CTA for signed-in users', () => {
    mockAuth.user = { uid: 'user-1' };
    render(<LandingCta />);

    fireEvent.click(screen.getByRole('button', { name: /przejdź do panelu/i }));

    expect(mockNavigate).toHaveBeenCalledWith('/dashboard');
  });

  it('ignores CTA clicks while auth state is still loading', () => {
    mockAuth.loading = true;
    render(<LandingCta />);

    fireEvent.click(screen.getByRole('button', { name: /załóż darmowe konto/i }));

    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
