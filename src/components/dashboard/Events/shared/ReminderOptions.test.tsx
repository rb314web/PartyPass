import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ReminderOptions from './ReminderOptions';

it('lets the organizer choose both times independently and warns when RSVP closes early', () => {
  function Form() {
    const [days, setDays] = React.useState<number[]>([]);
    return (
      <ReminderOptions
        days={days}
        onChange={setDays}
        start={new Date('2099-08-10T18:00Z')}
        deadline={new Date('2099-08-08T19:00Z')}
      />
    );
  }
  render(<Form />);
  const [week, day] = screen.getAllByRole('checkbox');
  expect(week).not.toBeChecked();
  expect(day).not.toBeChecked();
  expect(screen.getAllByText(/Po zamknięciu RSVP/)).toHaveLength(1);
  fireEvent.click(day);
  fireEvent.click(week);
  expect(day).toBeChecked();
  expect(week).toBeChecked();
  fireEvent.click(day);
  expect(day).not.toBeChecked();
  expect(week).toBeChecked();
});
