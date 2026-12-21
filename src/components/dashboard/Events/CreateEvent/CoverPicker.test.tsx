import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { occasionCovers, resolveEventCover } from '../../../../constants/eventCovers';
import CoverPicker from './CoverPicker';

it('filters themes without changing the saved selection', () => {
  const change = vi.fn();
  render(<CoverPicker value="lagoon" onChange={change} />);
  expect(screen.getAllByRole('radio')).toHaveLength(24);
  fireEvent.click(screen.getByRole('button', { name: 'Okazje' }));
  expect(screen.getAllByRole('radio')).toHaveLength(12);
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('radio', { name: 'Ślub i wesele' }));
  expect(change).toHaveBeenCalledWith('occasion-wedding');
  fireEvent.click(screen.getByRole('button', { name: 'Klasyczne' }));
  expect(screen.getByRole('radio', { name: 'Laguna' })).toBeChecked();
});

it('preserves selected occasion covers and legacy automatic designs', () => {
  for (const [key] of occasionCovers) {
    expect(resolveEventCover('old', key)).toBe(key);
  }
  expect(resolveEventCover('a')).toBe('coral');
});
