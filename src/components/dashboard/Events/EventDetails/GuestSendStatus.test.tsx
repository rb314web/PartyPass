import { render, screen } from '@testing-library/react';
import GuestSendStatus from './GuestSendStatus';

const at = { toDate: () => new Date(2027, 0, 1, 20, 30) };

it('shows the channel, kind and date of each message', () => {
  render(
    <GuestSendStatus
      guest={{
        status: 'pending',
        manualEmail: {
          invitation: { id: 'a', status: 'sent', at },
          reminder: { id: 'b', status: 'failed', at },
        },
        smsStatus: { invitation: { status: 'sent', at } },
      }}
    />
  );
  expect(
    screen.getByText('E-mail: zaproszenie wysłane · 01.01.2027 20:30')
  ).toBeInTheDocument();
  expect(
    screen.getByText(/E-mail: nie udało się wysłać przypomnienia/)
  ).toBeInTheDocument();
  expect(screen.getByText(/SMS: zaproszenie wysłane/)).toBeInTheDocument();
  expect(screen.queryByText(/Nie wysłano/)).not.toBeInTheDocument();
});

it('marks guests without a message, unless they already replied', () => {
  const { container, rerender } = render(
    <GuestSendStatus guest={{ status: 'pending' }} />
  );
  expect(
    screen.getByText('Nie wysłano jeszcze zaproszenia')
  ).toBeInTheDocument();
  rerender(<GuestSendStatus guest={{ status: 'accepted' }} />);
  expect(container).toBeEmptyDOMElement();
});

it('uses the date of older e-mails without details', () => {
  render(
    <GuestSendStatus
      guest={{ status: 'pending', lastInvitationSentAt: at.toDate() }}
    />
  );
  expect(screen.getByText(/E-mail: zaproszenie wysłane/)).toBeInTheDocument();
});

it('offers sending only while the invitation has not been sent', () => {
  const action = <button>Wyślij</button>;
  const { rerender } = render(
    <GuestSendStatus guest={{ status: 'pending' }} action={action} />
  );
  expect(screen.getByRole('button')).toBeInTheDocument();
  for (const [status, count] of [
    ['failed', 1],
    ['pending', 0],
    ['sent', 0],
  ] as const) {
    rerender(
      <GuestSendStatus
        guest={{
          status: 'pending',
          manualEmail: { invitation: { id: 'a', status, at } },
        }}
        action={action}
      />
    );
    expect(screen.queryAllByRole('button')).toHaveLength(count);
  }
});
