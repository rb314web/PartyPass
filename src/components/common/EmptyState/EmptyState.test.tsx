import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Calendar, type LucideIcon } from 'lucide-react';
import EmptyState from './EmptyState';

// Ikona z data-testid — pozwala sprawdzić, co EmptyState jej przekazuje, bez szukania <svg> w DOM.
const TestIcon = React.forwardRef<SVGSVGElement, React.ComponentProps<typeof Calendar>>(
  (props, ref) => <Calendar ref={ref} data-testid="empty-state-icon" {...props} />
) as LucideIcon;

describe('EmptyState', () => {
  const defaultProps = {
    icon: TestIcon,
    title: 'No events found',
    description: 'Create your first event to get started',
  };

  it('renders with required props', () => {
    render(<EmptyState {...defaultProps} />);

    expect(screen.getByText(defaultProps.title)).toBeInTheDocument();
    expect(screen.getByText(defaultProps.description)).toBeInTheDocument();
    expect(screen.getByTestId('empty-state-icon')).toBeInTheDocument();
  });

  it('renders action button when provided', () => {
    const action = {
      label: 'Create Event',
      onClick: vi.fn(),
    };

    render(<EmptyState {...defaultProps} action={action} />);

    const button = screen.getByRole('button', { name: action.label });
    expect(button).toBeInTheDocument();
  });

  it('calls action onClick when button is clicked', () => {
    const action = {
      label: 'Create Event',
      onClick: vi.fn(),
    };

    render(<EmptyState {...defaultProps} action={action} />);

    const button = screen.getByRole('button', { name: action.label });
    fireEvent.click(button);

    expect(action.onClick).toHaveBeenCalledTimes(1);
  });

  it('does not render action button when not provided', () => {
    render(<EmptyState {...defaultProps} />);

    const button = screen.queryByRole('button');
    expect(button).not.toBeInTheDocument();
  });

  it('applies correct CSS classes', () => {
    render(<EmptyState {...defaultProps} className="custom" />);
    expect(screen.getByTestId('empty-state')).toHaveClass('empty-state', 'custom');
  });

  it('renders icon with correct size', () => {
    render(<EmptyState {...defaultProps} />);
    const icon = screen.getByTestId('empty-state-icon');
    expect(icon).toHaveAttribute('width', '48');
    expect(icon).toHaveAttribute('height', '48');
  });
});