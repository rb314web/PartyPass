import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import Toast from './Toast';

describe('Toast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('renders with message', () => {
    const message = 'Test message';
    render(<Toast message={message} onClose={() => {}} />);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
  });

  it('calls onClose after default duration', () => {
    const onClose = vi.fn();
    render(<Toast message="Test" onClose={onClose} />);

    vi.advanceTimersByTime(5000);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose after custom duration', () => {
    const onClose = vi.fn();
    const duration = 3000;
    render(<Toast message="Test" onClose={onClose} duration={duration} />);

    vi.advanceTimersByTime(duration);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('clears timer on unmount', () => {
    const onClose = vi.fn();
    const { unmount } = render(<Toast message="Test" onClose={onClose} />);

    unmount();

    // Advance time - onClose should not be called since component unmounted
    vi.advanceTimersByTime(5000);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('applies correct CSS classes', () => {
    render(<Toast message="Test" onClose={() => {}} />);
    expect(screen.getByRole('alert')).toHaveClass('toast', 'toast--error');
  });

  it.each(['warning', 'success'] as const)(
    'announces %s politely and allows dismissal',
    type => {
      const onClose = vi.fn();
      render(<Toast message="Test" type={type} onClose={onClose} />);
      expect(screen.getByRole('status')).toHaveClass('toast--' + type);
      fireEvent.click(screen.getByRole('button'));
      expect(onClose).toHaveBeenCalledTimes(1);
    }
  );

  it('restarts only for a new message and calls the latest callback', () => {
    const close = vi.fn();
    const { rerender } = render(<Toast message="A" onClose={close} />);
    vi.advanceTimersByTime(4000);
    rerender(<Toast message="B" onClose={close} />);
    vi.advanceTimersByTime(4000);
    expect(close).not.toHaveBeenCalled();
    const latest = vi.fn();
    rerender(<Toast message="B" onClose={latest} />);
    vi.advanceTimersByTime(1000);
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('waits for mouse and keyboard interaction to finish', () => {
    const close = vi.fn();
    render(<Toast message="Test" onClose={close} />);
    const button = screen.getByRole('button');
    fireEvent.mouseEnter(button);
    vi.advanceTimersByTime(6000);
    fireEvent.focus(button);
    fireEvent.mouseLeave(button);
    vi.advanceTimersByTime(6000);
    expect(close).not.toHaveBeenCalled();
    fireEvent.blur(button);
    vi.advanceTimersByTime(5000);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
