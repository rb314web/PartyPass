import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Zap } from 'lucide-react';
import NavigationLinks, { type NavigationItem } from './NavigationLinks';

const items: NavigationItem[] = [
  { label: 'Funkcje', href: '#features', icon: <Zap />, description: 'Funkcje' },
  { label: 'Cennik', href: '#pricing', icon: <Zap />, description: 'Cennik' },
];

const onItemClick = vi.fn();

const renderAt = (path: string, props: Partial<React.ComponentProps<typeof NavigationLinks>> = {}) => {
  onItemClick.mockClear();
  render(
    <MemoryRouter initialEntries={[path]}>
      <NavigationLinks items={items} onItemClick={onItemClick} showDescriptions={false} {...props} />
    </MemoryRouter>
  );
};

describe('NavigationLinks', () => {
  it('renders real links with section hrefs on the landing page', () => {
    renderAt('/');

    expect(screen.getByRole('link', { name: 'Funkcje' })).toHaveAttribute('href', '#features');
  });

  it('points anchors to the landing page from other routes', () => {
    renderAt('/login');

    expect(screen.getByRole('link', { name: 'Cennik' })).toHaveAttribute('href', '/#pricing');
  });

  it('handles plain clicks in-app and leaves modifier clicks to the browser', () => {
    renderAt('/');
    const link = screen.getByRole('link', { name: 'Cennik' });

    fireEvent.click(link, { ctrlKey: true });
    expect(onItemClick).not.toHaveBeenCalled();

    fireEvent.click(link);
    expect(onItemClick).toHaveBeenCalledWith(items[1], 'header');
  });

  it('highlights the section reported by scroll-spy', () => {
    renderAt('/', { activeHref: '#pricing' });

    expect(screen.getByRole('link', { name: 'Cennik' })).toHaveAttribute('aria-current', 'location');
    expect(screen.getByRole('link', { name: 'Funkcje' })).not.toHaveAttribute('aria-current');
  });
});
