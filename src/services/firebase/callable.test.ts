import { httpsCallable } from './callable';

const sdk = vi.hoisted(() => vi.fn());
vi.mock('firebase/functions', () => ({
  httpsCallable: () => Object.assign(sdk, { stream: vi.fn() }),
}));

it('hides the HTTP status and keeps the error code', async () => {
  sdk.mockRejectedValueOnce(
    Object.assign(new Error('Brak wolnych miejsc. [429]'), {
      code: 'functions/resource-exhausted',
    })
  );
  await expect(httpsCallable({} as never, 'x')({})).rejects.toMatchObject({
    message: 'Brak wolnych miejsc.',
    code: 'functions/resource-exhausted',
  });
});

it.each(['internal', 'internal [0]', 'unavailable [503]'])(
  'explains a missing connection instead of showing "%s"',
  async message => {
    sdk.mockRejectedValueOnce(new Error(message));
    await expect(httpsCallable({} as never, 'x')({})).rejects.toThrow(
      'Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.'
    );
  }
);
