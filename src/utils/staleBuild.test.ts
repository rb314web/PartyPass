import { reloadStaleBuild } from './staleBuild';

const missing = new TypeError(
  'Failed to fetch dynamically imported module: https://x.test/assets/Events-old.js'
);

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('reloads once for a chunk removed by a new deployment', () => {
  const reload = vi.fn();
  expect(reloadStaleBuild(missing, reload)).toBe(true);
  expect(reloadStaleBuild(missing, reload)).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('does not reload for ordinary errors or without a connection', () => {
  const reload = vi.fn();
  expect(reloadStaleBuild(new Error('boom'), reload)).toBe(false);
  vi.stubGlobal('navigator', { onLine: false });
  expect(reloadStaleBuild(missing, reload)).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});
