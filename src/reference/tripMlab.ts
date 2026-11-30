import { SUITE, type MlabProfile } from '../config/suiteConfig';
import { NativeModules } from 'react-native';
import { RESEARCH_CONSENT } from '../participant/consent';
import { secureStorage } from '../auth/client';
import type { MeasurementStore } from '../storage/types';
import type { NetworkSnapshot } from '../network/types';
import { parseReferenceMessage, type ReferenceMessage } from './protocol';
import { referenceMeasurement } from './session';

export const MLAB_CONSENT = SUITE.consentVersion;
export const MLAB_RESERVATION = 200 * 1048576;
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
) {
  for (const type of ['ndt7_download', 'ndt7_upload'] as const) {
    const attempt = await store.beginAttempt(
      sessionId,
      type,
      new Date(scheduledAt).toISOString(),
    );
    await store.finishAttempt({
      ...referenceMeasurement(attempt, undefined, 'quota'),
      errorType: 'skipped',
      durationMs: 0,
      scheduledAt: new Date(scheduledAt).toISOString(),
      errorMessage: `M-Lab opportunity skipped before dispatch: ${reason}`,
      networkSnapshot: snapshot,
      raw: {
        library: 'ndt7-client-android',
        version: '0.2.2-skymeasure.4',
        source: 'admission_policy',
        request: { profile, reason },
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
  policy?: { profile: MlabProfile; endAt: number },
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
    version: '0.2.2-skymeasure.4',
    reservationBytes: uncapped ? null : MLAB_RESERVATION,
    byteThresholdPerDirection: uncapped ? null : 90 * 1048576,
    thresholdMayOvershoot: true,
    automatic: true,
    foregroundService: true,
    profile: policy?.profile ?? 'spread4',
    rollingByteAllowance:
      SUITE.mlab.profiles[policy?.profile ?? 'spread4'].byteBudgetPer24h,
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
        policy && native.runWithPolicy
          ? await native.runWithPolicy(
              id,
              consent,
              wifiHandle,
              policy.profile,
              policy.endAt,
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
        'QUOTA_BYTES',
        'QUOTA_SPACING',
        'QUOTA_DIRECTIONS',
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
        version: '0.2.2-skymeasure.4',
        method: 'ndt7_android_library',
        source: 'android_library_callbacks',
        byteThreshold: uncapped ? null : 90 * 1048576,
      },
    ),
    requestedBytes: uncapped ? null : 90 * 1048576,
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
        chargedBytes: response.chargedBytes ?? null,
        ledgerUncertain: response.ledgerUncertain ?? null,
      });
    await store.finishAttempt(result);
  }
  return results;
}

export async function mlabAdmission(
  profile: MlabProfile,
): Promise<{ allowed: boolean; reason: string; remainingBytes?: number }> {
  const adapter = NativeModules.CapstoneNdt7;
  if (!adapter?.admission)
    return { allowed: false, reason: 'native_policy_unavailable' };
  try {
    const result = JSON.parse(await adapter.admission(profile));
    return {
      allowed: result.allowed === true,
      reason:
        typeof result.reason === 'string' ? result.reason : 'invalid_response',
      remainingBytes: result.remainingBytes,
    };
  } catch {
    return { allowed: false, reason: 'STORAGE_OR_POLICY' };
  }
}
