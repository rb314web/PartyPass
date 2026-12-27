import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ContactService } from '../../../../services/firebase/contactService';
import EditContactModal from './EditContactModal';

vi.mock('../../../../services/firebase/contactService', () => ({
  ContactService: {
    checkEmailExists: vi.fn().mockResolvedValue(false),
    updateContact: vi.fn().mockResolvedValue({}),
  },
}));

it.each([true, false])(
  'requires a decision when the name and address change (same person %s)',
  async same => {
    const close = vi.fn();
    render(
      <EditContactModal
        open
        onClose={close}
        contact={{
          id: 'guest',
          userId: 'owner',
          firstName: 'Ala',
          lastName: 'Test',
          email: 'ala@example.test',
          createdAt: new Date(5000),
        }}
      />
    );
    const save = screen.getByRole('button', { name: 'Zapisz zmiany' });
    fireEvent.change(screen.getByPlaceholderText('Wprowadź imię'), {
      target: { value: 'Ewa' },
    });
    expect(save).toBeEnabled();
    const phone = screen.getByLabelText('Telefon');
    fireEvent.change(phone, { target: { value: '501111222' } });
    fireEvent.change(screen.getByPlaceholderText('np. anna@example.com'), {
      target: { value: 'ewa@example.test' },
    });
    expect(save).toBeDisabled();
    fireEvent.click(
      screen.getByRole('radio', {
        name: same ? /Tak, poprawiam/ : /Nie, zmieniam/,
      })
    );
    expect(phone).toHaveValue(same ? '501111222' : '');
    fireEvent.click(save);
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(ContactService.updateContact).toHaveBeenLastCalledWith(
      'guest',
      expect.objectContaining({ firstName: 'Ewa' }),
      5000,
      same,
      false
    );
  }
);
