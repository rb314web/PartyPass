import { tr } from '../../../i18n/tr';
import type { CreateContactData } from '../../../types';

export function validateContact(data: Partial<CreateContactData>) {
  const email = data.email?.trim() ?? '';
  if (!data.firstName?.trim() || !data.lastName?.trim())
    return tr('Podaj imię i nazwisko.');
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email) || email.length > 254)
    return tr('Sprawdź adres e-mail.');
  const phone = data.phone?.trim();
  if (
    phone &&
    (!/^\+?[\d ().-]+$/.test(phone) ||
      !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))
  )
    return tr('Numer telefonu powinien zawierać od 7 do 15 cyfr.');
  if (
    data.firstName.trim().length > 200 ||
    data.lastName.trim().length > 200 ||
    (phone?.length ?? 0) > 50 ||
    (data.notes?.length ?? 0) > 10000 ||
    (data.dietaryRestrictions?.length ?? 0) > 10000
  )
    return tr('Przekroczono dopuszczalną długość pola.');
  if ((data.tags?.length ?? 0) > 100 || data.tags?.some(t => t.length > 100))
    return tr('Możesz dodać do 100 tagów po 100 znaków.');
  return '';
}
