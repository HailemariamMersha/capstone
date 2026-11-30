import { SUITE, type MlabProfile } from '../config/suiteConfig';
import { NativeModules } from 'react-native';
import { RESEARCH_CONSENT } from '../participant/consent';
import { secureStorage } from '../auth/client';
import type { MeasurementStore } from '../storage/types';
import type { NetworkSnapshot } from '../network/types';
import { parseReferenceMessage, type ReferenceMessage } from './protocol';
import { referenceMeasurement } from './session';
import { frequencyLedger, type FrequencyLedger } from './ledger';

export const MLAB_CONSENT = SUITE.consentVersion;
export async function requireMlabConsent(owner: string) {
  const raw = await secureStorage.getItem(`profile.${owner}`);
  const profile = raw ? JSON.parse(raw) : null;
  if (!owner || profile?.consentVersion !== RESEARCH_CONSENT)
    throw new Error(
      'Review the updated research and M-Lab publication information before starting.',
    );
}

/** A scheduled pair refused before dispatch is evidence, not a failed probe. */
export async function skipTripMlab(
  store: MeasurementStore,
  sessionId: string,
  scheduledAt: number,
  profile: MlabProfile,
  reason: string,
  snapshot: NetworkSnapshot,
  ledger?: FrequencyLedger | null,
) {
  for (const type of ['ndt7_download', 'ndt7_upload'] as const) {
    const attempt = await store.beginAttempt(
      sessionId,
      type,
      new Date(scheduledAt).toISOString(),
    );
    await store.finishAttempt({
      ...referenceMeasurement(attempt, undefined, 'quota', {
        library: 'ndt7-client-android',
        version: '0.2.2-skymeasure.5',
        method: 'ndt7_android_library',
        source: 'admission_policy',
        byteThreshold: null,
      }),
      errorType: 'skipped',
      durationMs: 0,
      scheduledAt: new Date(scheduledAt).toISOString(),
      errorMessage: `M-Lab opportunity skipped before dispatch: ${reason}`,
      networkSnapshot: snapshot,
      raw: {
        library: 'ndt7-client-android',
        version: '0.2.2-skymeasure.5',
        source: 'admission_policy',
        request: { profile, reason, frequencyLedger: ledger ?? null },
        callbacks: [],
        unavailable: [],
      },
    });
  }
}

/** Executes in the existing measurement activity/segment; never overlaps uploads. */
export async function runTripMlab(
  store: MeasurementStore,
  sessionId: string,
  consent: string,
  wifiHandle: string,
  snapshot: NetworkSnapshot,
  signal: AbortSignal,
  scheduledAt?: number,
  uncapped = false,
  interruptionReason?: () => string | null,
  policy?: {
    profile: MlabProfile;
    endAt: number;
    groundTest?: boolean;
    tripId?: string;
    roundIndex?: number;
  },
) {
  if (consent !== MLAB_CONSENT)
    throw new Error('M-Lab publication consent required.');
  const native = NativeModules.CapstoneNdt7 as
    | {
        run(
          id: string,
          consentVersion: string,
          handle: string,
          uncapped: boolean,
        ): Promise<string>;
        runWithPolicy?(
          id: string,
          consent: string,
          handle: string,
          profile: string,
          endAt: number,
          groundTest: boolean,
        ): Promise<string>;
        runScheduled?(
          id: string,
          consent: string,
          handle: string,
          profile: string,
          endAt: number,
          groundTest: boolean,
          tripId: string,
          roundIndex: number,
        ): Promise<string>;
        cancel(id: string): void;
      }
    | undefined;
  const attempts = [];
  for (const type of ['ndt7_download', 'ndt7_upload'] as const)
    attempts.push(
      await store.beginAttempt(
        sessionId,
        type,
        new Date(scheduledAt ?? Date.now()).toISOString(),
      ),
    );
  const id = attempts[0].id;
  const dispatchedAt = Date.now(),
    monotonicAt = performance.now();
  await store.addEvent(sessionId, 'reference_consent', {
    consentVersion: consent,
    policyUrl: 'https://www.measurementlab.net/privacy/',
    publicIpAndResultsPublished: true,
    library: 'ndt7-client-android',
    version: '0.2.2-skymeasure.5',
    byteThresholdPerDirection: null,
    bytePolicy: 'time_only',
    automatic: true,
    foregroundService: true,
    profile: policy?.profile ?? SUITE.mlab.profile,
    quotaScope: 'installation_rolling_24h_both_directions',
  });
  let response: ReferenceMessage = {
    version: 1,
    runId: id,
    type: 'finished',
    reason: 'unsupported',
    results: [],
  };
  const cancel = () => native?.cancel(id);
  signal.addEventListener('abort', cancel);
  try {
    if (signal.aborted) response.reason = 'cancelled';
    else if (native)
      response = parseReferenceMessage(
        policy?.tripId && native.runScheduled
          ? await native.runScheduled(
              id,
              consent,
              wifiHandle,
              policy.profile,
              policy.endAt,
              policy.groundTest ?? false,
              policy.tripId,
              policy.roundIndex ?? 0,
            )
          : policy && native.runWithPolicy
          ? await native.runWithPolicy(
              id,
              consent,
              wifiHandle,
              policy.profile,
              policy.endAt,
              policy.groundTest ?? false,
            )
          : await native.run(id, consent, wifiHandle, uncapped),
        id,
      );
  } catch (error) {
    response.reason = signal.aborted
      ? 'cancelled'
      : /^QUOTA/.test((error as { code?: string })?.code ?? '')
      ? 'quota'
      : 'network';
    // Native errors expose stable codes, never signed Locate URLs or credentials.
    const code = (error as { code?: string })?.code;
    await store.addEvent(sessionId, 'reference_unavailable', {
      reason: [
        'QUOTA',
        'QUOTA_COUNT',
        'QUOTA_SPACING',
        'QUOTA_DIRECTIONS',
        'CLOCK_ROLLBACK',
        'ROUTE',
        'CONSENT',
        'STORAGE',
        'BUSY',
        'POLICY',
      ].includes(code ?? '')
        ? code
        : 'native_or_response_error',
    });
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  const finishedAt = Date.now();
  const timingValid =
    Math.abs(finishedAt - dispatchedAt - (performance.now() - monotonicAt)) <=
    SUITE.collector.timingGapToleranceMs;
  const results = attempts.map(attempt => ({
    ...referenceMeasurement(
      attempt,
      response.results.find(
        r =>
          r.direction ===
          (attempt.type === 'ndt7_download' ? 'download' : 'upload'),
      ),
      response.reason ?? 'invalid_response',
      {
        library: 'ndt7-client-android',
        version: '0.2.2-skymeasure.5',
        method: 'ndt7_android_library',
        source: 'android_library_callbacks',
        byteThreshold: null,
      },
    ),
    requestedBytes: null,
    ...(!response.results.find(
      r =>
        r.direction ===
        (attempt.type === 'ndt7_download' ? 'download' : 'upload'),
    )?.cleanClose && signal.aborted
      ? {
          interruptionReason: interruptionReason?.() ?? 'trip_ended',
          errorType: 'interrupted' as const,
          success: false,
          value: null,
        }
      : {}),
    networkSnapshot: snapshot,
  }));
  for (const result of results) {
    const nativeResult = response.results.find(
      r =>
        r.direction ===
        (result.type === 'ndt7_download' ? 'download' : 'upload'),
    );
    const start = nativeResult?.startedAtMs ?? dispatchedAt,
      end = nativeResult?.endedAtMs ?? finishedAt;
    result.scheduling = {
      scheduledAt: new Date(scheduledAt ?? dispatchedAt).toISOString(),
      startedAt: new Date(start).toISOString(),
      callbackAt: new Date(end).toISOString(),
      saveRequestedAt: new Date().toISOString(),
      timingValid: timingValid && end >= start,
      reportedValue: result.value ?? null,
      latenessMs: start - (scheduledAt ?? dispatchedAt),
      wallDurationMs: end - start,
      startElapsedRealtimeMs: null,
      endElapsedRealtimeMs: null,
    };
    if (!result.scheduling.timingValid)
      Object.assign(result, {
        value: null,
        success: false,
        errorType: 'interrupted',
        interruptionReason: 'clock_gap',
      });
    if (result.reference)
      Object.assign(result.reference, {
        runId: id,
        profile: response.profile ?? policy?.profile,
        frequencyLedger: response.frequencyLedger ?? null,
        ledgerUncertain: response.ledgerUncertain ?? null,
      });
    await store.finishAttempt(result);
  }
  if (response.frequencyLedger)
    await store.addEvent(sessionId, 'mlab_frequency_snapshot', {
      reason: 'finished',
      ledger: response.frequencyLedger,
    });
  return results;
}

export async function mlabAdmission(
  profile: MlabProfile,
  window?: { tripId: string; roundIndex: number },
): Promise<{
  allowed: boolean;
  reason: string;
  ledger?: FrequencyLedger | null;
}> {
  try {
    const ledger = await frequencyLedger(profile, window);
    return ledger
      ? { allowed: ledger.allowed, reason: ledger.reason, ledger }
      : { allowed: false, reason: 'native_policy_unavailable' };
  } catch {
    return { allowed: false, reason: 'STORAGE_OR_POLICY' };
  }
}
