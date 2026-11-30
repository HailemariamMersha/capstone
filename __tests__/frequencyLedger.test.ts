import { NativeModules } from 'react-native';
import { parseLedger, frequencyLedger } from '../src/reference/ledger';
import { targetDescription, targetGroupKey } from '../src/measurements/target';
const snapshot = {
  ledgerVersion: 3,
  capturedAt: 1000,
  profile: 'hourly',
  allowed: false,
  reason: 'QUOTA_SPACING',
  usedPairs: 1,
  maxPairs: 16,
  minSpacingMs: 3300000,
  maxDirectionStarts: 36,
  nextEligibleAt: 3300000,
  entries: [
    {
      id: 'legacy:0',
      at: 0,
      ageMs: 1000,
      expiresAt: 86400000,
      status: 'migrated',
      pending: false,
      migrated: true,
      directionStarts: 2,
      observedDownloadBytes: 0,
      observedUploadBytes: null,
      legacyChargedBytes: 2500000000,
    },
  ],
  byteAccounting: 'observed_application_payload_only',
};
test('ledger preserves zero, unknown and historical charges separately and validates native data', async () => {
  expect(parseLedger(snapshot).entries[0]).toMatchObject({
    observedDownloadBytes: 0,
    observedUploadBytes: null,
  });
  expect(() =>
    parseLedger({
      ...snapshot,
      entries: [{ ...snapshot.entries[0], observedDownloadBytes: -1 }],
    }),
  ).toThrow();
  expect(() => parseLedger({ ...snapshot, capturedAt: NaN })).toThrow();
  NativeModules.CapstoneNdt7 = {
    admission: jest.fn().mockResolvedValue(JSON.stringify(snapshot)),
  };
  expect((await frequencyLedger())?.reason).toBe('QUOTA_SPACING');
  expect(NativeModules.CapstoneNdt7.admission).toHaveBeenCalledWith('hourly');
});
test('target labels distinguish destination, control role and TCP port without using reply addresses', () => {
  expect(
    targetDescription({
      type: 'tcp_connect',
      targetRole: 'fixed_control',
      targetHost: '142.250.190.238',
      targetPort: 443,
    }),
  ).toBe('142.250.190.238:443 · Fixed-IP control');
  expect(
    targetDescription({
      type: 'icmp_burst',
      targetRole: 'primary',
      targetHost: 'google.com',
    }),
  ).toBe('google.com · Primary');
  expect(targetDescription({ type: 'icmp_burst' })).toBe(
    'Target not recorded · Unclassified',
  );
  expect(
    targetGroupKey({ type: 'icmp_burst', targetHost: 'google.com' }),
  ).not.toBe(
    targetGroupKey({ type: 'icmp_burst', targetHost: '142.250.190.238' }),
  );
});
test('window admission passes trip/round identity to the native guard instead of relaxing the ordinary guard', async () => {
  NativeModules.CapstoneNdt7 = {
    admission: jest.fn().mockResolvedValue(JSON.stringify(snapshot)),
    admissionForWindow: jest
      .fn()
      .mockResolvedValue(
        JSON.stringify({ ...snapshot, minSpacingMs: 1800000 }),
      ),
  };
  expect(
    (await frequencyLedger('hourly', { tripId: 'trip-a', roundIndex: 2 }))
      ?.minSpacingMs,
  ).toBe(1800000);
  expect(NativeModules.CapstoneNdt7.admissionForWindow).toHaveBeenCalledWith(
    'hourly',
    'trip-a',
    2,
  );
  await frequencyLedger('hourly');
  expect(NativeModules.CapstoneNdt7.admission).toHaveBeenCalledWith('hourly');
});
