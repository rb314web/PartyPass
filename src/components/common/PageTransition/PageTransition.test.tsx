import React, { lazy, Suspense } from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PageTransition from './PageTransition';

it('keeps the previous tab visible while the next module loads', async () => {
  let resolve!: (module: { default: React.FC }) => void;
  const Next = lazy(() => new Promise<{ default: React.FC }>(done => {
    resolve = done;
  }));
  const view = (pathname: string) => (
    <MemoryRouter>
      <PageTransition location={{ pathname, search: '', hash: '', state: null, key: pathname }}>
        {location => (
          <Suspense fallback="Skeleton">
            {location.pathname === '/' ? 'Home' : <Next />}
          </Suspense>
        )}
      </PageTransition>
    </MemoryRouter>
  );
  const { rerender } = render(view('/'));
  rerender(view('/events'));
  expect(screen.getByText('Home')).toBeVisible();
  expect(screen.queryByText('Skeleton')).toBeNull();
  await act(async () => resolve({ default: () => <div>Events</div> }));
  expect(screen.getByText('Events')).toBeVisible();
});
