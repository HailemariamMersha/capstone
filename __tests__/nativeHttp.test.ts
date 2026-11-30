import { NativeModules } from 'react-native';
import { researchFetch } from '../src/sync/nativeHttp';
jest.mock('react-native', () => ({
  NativeModules: {
    SkyMeasureResearchHttp: { request: jest.fn(), cancel: jest.fn() },
  },
}));

test('abort retains ownership until native HTTP reports cancellation cleanup', async () => {
  const native = NativeModules.SkyMeasureResearchHttp;
  let stopped!: (reason: Error) => void;
  native.request.mockImplementation(
    () =>
      new Promise((_resolve, reject) => {
        stopped = reject;
      }),
  );
  const stop = new AbortController();
  let settled = false;
  const work = researchFetch('https://example.invalid/api/v2/test', {
    method: 'POST',
    body: '{}',
    signal: stop.signal,
  }).finally(() => {
    settled = true;
  });
  const caught = work.catch(e => e);
  stop.abort();
  await Promise.resolve();
  expect(native.cancel).toHaveBeenCalledTimes(1);
  expect(settled).toBe(false);
  stopped(new Error('native cancellation completed'));
  expect((await caught).message).toContain('cancellation completed');
  expect(settled).toBe(true);
});

test('pre-cancelled requests never enter the native transport', async () => {
  const native = NativeModules.SkyMeasureResearchHttp;
  native.request.mockClear();
  const stop = new AbortController();
  stop.abort();
  await expect(
    researchFetch('https://example.invalid', { signal: stop.signal }),
  ).rejects.toThrow(/before dispatch/);
  expect(native.request).not.toHaveBeenCalled();
});

test('an admitted network window blocks API dispatch through its guard and until explicit cleanup release', async () => {
  const {
    setExclusiveNetworkWindow,
  } = require('../src/services/networkWindow');
  const native = NativeModules.SkyMeasureResearchHttp;
  native.request.mockClear();
  setExclusiveNetworkWindow(Date.now() + 1000);
  await expect(researchFetch('https://example.invalid', {})).rejects.toThrow(
    'M-Lab window',
  );
  expect(native.request).not.toHaveBeenCalled();
  setExclusiveNetworkWindow(null);
});
