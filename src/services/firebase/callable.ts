import { httpsCallable as sdkCallable } from 'firebase/functions';
import { tr, trMessage } from '../../i18n/tr';

// The Firebase SDK appends the HTTP status ("... [429]") to messages shown to users.
export const httpsCallable = ((functions, name, options) => {
  const call = sdkCallable(functions, name, options);
  return Object.assign(
    async (data?: unknown) => {
      try {
        return await call(data);
      } catch (error) {
        if (error instanceof Error) {
          const message = error.message.replace(/ \[\d+\]$/, '');
          // Without a server response the SDK only reports its own error code.
          error.message = /^(internal|unavailable|deadline-exceeded)$/i.test(
            message
          )
            ? tr('Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.')
            : trMessage(message);
        }
        throw error;
      }
    },
    { stream: call.stream }
  );
}) as typeof sdkCallable;
