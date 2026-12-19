import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom';
import Search from './Search';

const search = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'user' } }),
}));
vi.mock('../../services/searchService', () => ({
  default: { search, saveRecentSearch: vi.fn() },
}));

const view = () =>
  render(
    <MemoryRouter initialEntries={['/dashboard/search?q=anna']}>
      <Search />
    </MemoryRouter>
  );

beforeEach(() => {
  search.mockReset().mockResolvedValue([]);
});

it('applies each type or limit change once', async () => {
  view();
  await screen.findByText('Brak wyników');
  fireEvent.click(screen.getByRole('button', { name: 'Kontakty' }));
  await waitFor(() => expect(search).toHaveBeenCalledTimes(2));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '50' } });
  await waitFor(() => expect(search).toHaveBeenCalledTimes(3));
  expect(search).toHaveBeenLastCalledWith('user', 'anna', {
    types: ['contact'],
    limit: 50,
  });
});

it('ignores a late response after clearing the field', async () => {
  let complete!: (results: unknown[]) => void;
  search.mockReturnValueOnce(
    new Promise(resolve => {
      complete = resolve;
    })
  );
  view();
  await waitFor(() => expect(search).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByLabelText('Wyczyść pole wyszukiwania'));
  await act(async () =>
    complete([{ type: 'contact', title: 'Anna', id: '1' }])
  );
  expect(screen.getByText('Co chcesz znaleźć?')).toBeVisible();
  expect(screen.queryByText('Anna')).toBeNull();
});

it('restores query and filters after navigating back from a result', async () => {
  search.mockResolvedValue([
    { type: 'event', id: '1', title: 'Bal', url: '/dashboard/events/1' },
  ]);
  const Details = () => {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>Wstecz</button>;
  };
  render(
    <MemoryRouter initialEntries={['/dashboard/search']}>
      <Routes>
        <Route path="/dashboard/search" element={<Search />} />
        <Route path="/dashboard/events/1" element={<Details />} />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'bal' } });
  fireEvent.click(screen.getByRole('button', { name: 'Wydarzenia' }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '50' } });
  fireEvent.click(
    await screen.findByRole('button', { name: /Bal Wydarzenie/ })
  );
  fireEvent.click(await screen.findByText('Wstecz'));
  expect(await screen.findByRole('searchbox')).toHaveValue('bal');
  expect(screen.getByRole('combobox')).toHaveValue('50');
  expect(screen.getByRole('button', { name: 'Wydarzenia' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
});
