import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Event } from '../../../../types';
import DuplicateEventModal from './DuplicateEventModal';

it.each([
  ['2030-07-07', '20:15', new Date(2030, 6, 7, 20, 15), false],
  ['2030-07-07', '20:15', new Date(2030, 6, 7, 20, 15), true],
  ['2030-07-07', '', new Date(2030, 6, 7, 18), false],
  ['', '20:15', new Date(2030, 0, 8, 20, 15), false],
] as const)(
  'sends the selected date and time %s %s (case %#)',
  async (date, time, expected, timeFirst) => {
    const submit = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn();
    const event = {
      date: new Date(2030, 0, 1, 18),
      title: 'Spotkanie',
      guestCount: 2,
    } as Event;
    render(
      <DuplicateEventModal
        isOpen
        onClose={close}
        event={event}
        onDuplicate={submit}
      />
    );
    fireEvent.click(screen.getByText('Inna data'));
    const changes = [
      ['Data kopii', date],
      ['Godzina kopii', time],
    ];
    if (timeFirst) changes.reverse();
    for (const [label, value] of changes) {
      if (value)
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(
      screen.getByRole('button', { name: 'Duplikuj wydarzenie' })
    );
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ date: expected })
    );
  }
);
