import React from 'react';
import { render, screen } from '@testing-library/react';
import LoadingSpinner from './LoadingSpinner';

describe('LoadingSpinner', () => {
  it('renders with default props', () => {
    render(<LoadingSpinner />);
    const spinner = screen.getByRole('status');
    expect(spinner).toHaveClass('loading-spinner--md');
  });

  it('renders with small size', () => {
    render(<LoadingSpinner size="sm" />);
    const spinner = screen.getByRole('status');
    expect(spinner).toHaveClass('loading-spinner--sm');
  });

  it('renders with large size', () => {
    render(<LoadingSpinner size="lg" />);
    const spinner = screen.getByRole('status');
    expect(spinner).toHaveClass('loading-spinner--lg');
  });

  it('renders without crashing', () => {
    render(<LoadingSpinner />);
    expect(screen.getByRole('status', { name: /ładowanie/i })).toHaveClass('loading-spinner');
  });

  it('does not render text when not provided', () => {
    render(<LoadingSpinner />);
    // Check that no paragraph element exists
    const textElement = screen.queryByRole('paragraph');
    expect(textElement).toBeNull();
  });

  it('applies correct CSS classes', () => {
    render(<LoadingSpinner size="lg" />);
    const spinner = screen.getByRole('status');
    expect(spinner).toHaveClass('loading-spinner', 'loading-spinner--lg');
  });
});