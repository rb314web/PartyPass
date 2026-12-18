import React from 'react';
import { render, screen } from '@testing-library/react';
import SocialProof from './SocialProof';

describe('SocialProof', () => {
  it('renders section with accessible title', () => {
    render(<SocialProof />);

    const section = screen.getByRole('region', { name: /od urodzin po gale/i });
    expect(section).toBeInTheDocument();
    expect(section).toHaveAttribute('aria-labelledby', 'social-proof-title');
    expect(screen.getByRole('heading', { level: 2, name: /od urodzin po gale/i })).toHaveAttribute(
      'id',
      'social-proof-title'
    );
  });

  it('renders metrics', () => {
    render(<SocialProof />);

    expect(screen.getByText('2 min')).toBeInTheDocument();
    expect(screen.getByText(/do pierwszego zaproszenia/i)).toBeInTheDocument();
    expect(screen.getByText('1 link')).toBeInTheDocument();
    expect(screen.getByText(/rsvp dla każdego gościa/i)).toBeInTheDocument();
  });

  it('renders use cases without fabricated testimonials', () => {
    render(<SocialProof />);

    expect(
      screen.getByRole('heading', { level: 3, name: /koniec z odpowiedziami rozsianymi po czatach/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: /kod qr na każdym zaproszeniu/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: /aktualna lista gości bez arkuszy/i })).toBeInTheDocument();
    expect(screen.queryByText(/charakter ilustracyjny/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/karolina s\./i)).not.toBeInTheDocument();
  });
});
