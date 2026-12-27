import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createDateFormats, DashboardAppearance, useDateFormats } from './useAppearance';
import { UserSettingsService } from '../services/firebase/userSettingsService';

vi.mock('./useAuth', () => ({ useAuth: () => ({user: {id:'owner'}}) }));

function Example() {
  const display = useDateFormats();
  const date = new Date(2026, 1, 5, 19, 3);
  return <span>{display.date(date)} {display.time(date)}</span>;
}

it('applies saved preferences across the dashboard and clears them on exit', () => {
  const client = new QueryClient({defaultOptions:{queries:{staleTime:Infinity}}});
  client.setQueryData(UserSettingsService.appearanceQuery('owner').queryKey,{
    dateFormat:'YYYY-MM-DD',timeFormat:'12h',compactMode:true,highContrast:true,reducedMotion:true,
  });
  const {unmount} = render(<QueryClientProvider client={client}><DashboardAppearance><Example /></DashboardAppearance></QueryClientProvider>);
  expect(screen.getByText('2026-02-05 7:03 PM')).toBeVisible();
  expect(document.documentElement).toHaveClass('pp-compact','pp-contrast','pp-reduce-motion');
  unmount();
  expect(document.documentElement).not.toHaveClass('pp-compact');
});

it('formats the same instant in the event zone, including the calendar day', () => {
  const display = createDateFormats({dateFormat:'YYYY-MM-DD', timeFormat:'24h'});
  const date = new Date('2027-01-15T23:30:00Z');
  expect(display.date(date,'Europe/Warsaw')).toBe('2027-01-16');
  expect(display.time(date,'Europe/Warsaw')).toBe('00:30');
  expect(display.date(date,'America/New_York')).toBe('2027-01-15');
  expect(display.time(date,'America/New_York')).toBe('18:30');
});
