import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import BottomNavigation from './BottomNavigation';

const logout = vi.fn();
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ logout }),
}));

vi.mock('../../../utils/preloadDashboardRoute', () => ({
  preloadDashboardRoute: vi.fn(),
}));

function showNavigation(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <BottomNavigation />
    </MemoryRouter>
  );
}

it('keeps the mobile bar off public pages', () => {
  showNavigation('/login');
  expect(screen.queryByRole('navigation')).toBeNull();
});

it('allows signing out from More on the dashboard', () => {
  showNavigation('/dashboard');
  fireEvent.click(screen.getByRole('button', { name: 'Więcej' }));
  fireEvent.click(screen.getByRole('button', { name: 'Wyloguj się' }));
  expect(logout).toHaveBeenCalledTimes(1);
});

it('marks the parent section on nested routes and closes More after navigation', () => {
  showNavigation('/dashboard/events/edit/1');
  expect(screen.getByRole('link', { current: 'page' })).toHaveAccessibleName(
    'Wydarzenia'
  );
  const more = screen.getByRole('button', { name: 'Więcej' });
  fireEvent.click(more);
  expect(more).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('link', { name: 'Plan' }));
  expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(more).toHaveAttribute('data-active', 'true');
  expect(screen.getByRole('link', { current: 'page' })).toHaveAccessibleName(
    'Plan'
  );
});

it('dismisses the extra links on outside taps or Escape and returns keyboard focus', () => {
  showNavigation('/dashboard');
  const more = screen.getByRole('button', { name: 'Więcej' });
  fireEvent.click(more);
  fireEvent.pointerDown(document.body);
  expect(more).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(more);
  const link = screen.getByRole('link', { name: 'Aktywności' });
  link.focus();
  fireEvent.keyDown(link, { key: 'Escape' });
  expect(more).toHaveFocus();
  expect(more).toHaveAttribute('aria-expanded', 'false');
});
