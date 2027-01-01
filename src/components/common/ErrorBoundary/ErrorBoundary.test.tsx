import React from 'react';
import { render, screen } from '@testing-library/react';
import ErrorBoundary from './ErrorBoundary';

const ThrowError = () => {
  throw new Error('Test error');
};

describe('ErrorBoundary', () => {
  it('renders children when no error', () => {
    render(
      <ErrorBoundary>
        <div>Test content</div>
      </ErrorBoundary>
    );
    expect(screen.getByText('Test content')).toBeInTheDocument();
  });

  it('renders error UI when error occurs', () => {
    const consoleSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <ThrowError />
      </ErrorBoundary>
    );

    expect(screen.getByText(/coś poszło nie tak/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /odśwież stronę/i })
    ).toBeInTheDocument();

    consoleSpy.mockRestore();
  });

  it('closes the error screen after moving to another page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary resetKey="/a">
        <ThrowError />
      </ErrorBoundary>
    );
    rerender(
      <ErrorBoundary resetKey="/b">
        <div>Next page</div>
      </ErrorBoundary>
    );
    expect(screen.getByText('Next page')).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});
