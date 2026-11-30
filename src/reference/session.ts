import { NativeModules } from 'react-native';
import type { Measurement, ProbeErrorType } from '../measurements/types';
import { DEFAULT_SESSION_CONFIG } from '../sessions/config';
import { acquireActivity } from '../services/activityGate';
import type { MeasurementStore } from '../storage/types';
import type { ReferenceResult } from './protocol';
import { NDT7_VERSION, REFERENCE_BYTE_THRESHOLD } from './html';

export async function createReferenceSession(
  store: MeasurementStore,
  accepted: boolean,
  participant?: { ownerId: string; collectorVersion: string },
) {
  if (!accepted) {
    throw new Error('Accept M-Lab data publication before starting.');
  }
  if (participant && !participant.ownerId.trim()) {
    throw new Error('Sign in before starting a speed test.');
  }
  const release = acquireActivity('reference');
  const quotaAdapter = NativeModules.CapstoneNdt7;
  const quotaId = `browser:${Date.now()}:${Math.random()
    .toString(16)
    .slice(2)}`;
  let threshold = REFERENCE_BYTE_THRESHOLD,
    quotaReserved = false;
  let id: string | undefined;
  const attempts: Measurement[] = [];
  try {
    if (quotaAdapter?.reserveExternal) {
      const decision = JSON.parse(await quotaAdapter.reserveExternal(quotaId));
      if (!decision.allowed)
        throw new Error(`M-Lab opportunity unavailable: ${decision.reason}`);
      quotaReserved = true;
      threshold = Math.min(threshold, Math.floor(decision.remainingBytes / 2));
      if (threshold < 1) throw new Error('M-Lab byte allowance exhausted');
    }
    id = await store.createSession(
      {
        ...DEFAULT_SESSION_CONFIG,
        mode: 'ndt7_reference',
        serverUrl: 'https://locate.measurementlab.net',
        referenceByteThreshold: threshold,
        maxPayloadBytes: 2 * threshold,
        maxDurationMs: 45000,
        ...(participant
          ? { collectorVersion: participant.collectorVersion }
          : {}),
      },
      undefined,
      participant?.ownerId,
    );
    await store.addEvent(id, 'reference_consent', {
      policyUrl: 'https://www.measurementlab.net/privacy/',
      library: '@m-lab/ndt7',
      version: NDT7_VERSION,
      publicIpAndResultsPublished: true,
      byteThresholdPerDirection: threshold,
      thresholdMayOvershoot: true,
      foregroundOnly: true,
    });
    for (const type of ['ndt7_download', 'ndt7_upload'] as const) {
      attempts.push(
        await store.beginAttempt(id, type, new Date().toISOString()),
      );
    }
  } catch (error) {
    if (quotaReserved)
      await quotaAdapter.settleExternal(quotaId, 0, true).catch(() => {});
    try {
      if (id) {
        await store.endSession(id, 'interrupted', 'Reference setup failed.');
      }
    } finally {
      release();
    }
    throw error;
  }
  const sessionId = id;
  let finishing: Promise<void> | undefined;
  return {
    id: sessionId,
    byteThreshold: threshold,
    finish(results: ReferenceResult[], stopReason: string): Promise<void> {
      if (finishing) {
        return finishing;
      }
      finishing = (async () => {
        try {
          for (const attempt of attempts) {
            await store.finishAttempt(
              referenceMeasurement(
                attempt,
                results.find(
                  item =>
                    item.direction ===
                    (attempt.type === 'ndt7_download' ? 'download' : 'upload'),
                ),
                stopReason,
              ),
            );
          }
          await store.endSession(
            sessionId,
            'completed',
            `NDT7 reference ended: ${stopReason}`,
          );
        } catch (error) {
          await store.endSession(
            sessionId,
            'interrupted',
            'Reference result persistence failed.',
          );
          throw error;
        } finally {
          if (quotaReserved) {
            const known =
              stopReason === 'complete' &&
              results.length === 2 &&
              results.every(
                r =>
                  r.clientBytes != null &&
                  r.reason === 'complete' &&
                  r.cleanClose,
              );
            await quotaAdapter
              .settleExternal(
                quotaId,
                known ? results.reduce((n, r) => n + r.clientBytes!, 0) : -1,
                stopReason !== 'complete',
              )
              .catch(() => {});
          }
          release();
        }
      })();
      return finishing;
    },
  };
}
export type ReferenceSession = Awaited<
  ReturnType<typeof createReferenceSession>
>;

export function referenceMeasurement(
  attempt: Measurement,
  result: ReferenceResult | undefined,
  stopReason: string,
  provenance: {
    library: '@m-lab/ndt7' | 'ndt7-client-android';
    version: string;
    method: string;
    source: string;
    byteThreshold: number | null;
  } = {
    library: '@m-lab/ndt7',
    version: NDT7_VERSION,
    method: 'ndt7_webview_reference',
    source: 'web_worker_messages',
    byteThreshold: REFERENCE_BYTE_THRESHOLD,
  },
): Measurement {
  const direction = attempt.type === 'ndt7_download' ? 'download' : 'upload';
  let reason =
    result && result.reason !== 'running'
      ? result.reason
      : stopReason === 'complete'
      ? 'invalid_response'
      : stopReason;
  const bytes =
    direction === 'download' ? result?.clientBytes : result?.serverBytes;
  const seconds =
    direction === 'download' ? result?.clientSeconds : result?.serverSeconds;
  const success =
    reason === 'complete' &&
    result?.opened === true &&
    result?.cleanClose === true &&
    bytes != null &&
    bytes > 0 &&
    seconds != null &&
    seconds > 0;
  if (!success && reason === 'complete') {
    reason = 'invalid_response';
  }
  const failure: ProbeErrorType =
    reason === 'rate_limit' || reason === 'no_server' || reason === 'quota'
      ? 'skipped'
      : reason === 'cancelled' || reason === 'data_threshold'
      ? 'cancelled'
      : reason === 'timeout'
      ? 'timeout'
      : reason === 'network'
      ? 'network'
      : reason === 'interrupted'
      ? 'interrupted'
      : 'invalid_response';
  return {
    ...attempt,
    ...(result?.startedAtMs != null
      ? { timestamp: new Date(result.startedAtMs).toISOString() }
      : {}),
    success,
    errorType: success ? null : failure,
    errorMessage: success
      ? null
      : `NDT7 reference: ${reason}. Partial samples are retained.`,
    durationMs: (result?.clientSeconds ?? result?.serverSeconds ?? 0) * 1000,
    value: success ? (bytes! * 8) / seconds! / 1000000 : null,
    unit: 'Mbps',
    transferredBytes: result?.clientBytes ?? null,
    probeServer: result
      ? `wss://${result.host}/ndt/v7/${direction}`
      : attempt.probeServer,
    targetHost: result?.host,
    method:
      direction === 'upload' && result?.serverCounterSource === 'tcp_info'
        ? `${provenance.method}_server_tcp`
        : provenance.method,
    raw: {
      library: provenance.library,
      version: provenance.version,
      source: provenance.source,
      request: { direction, host: result?.host },
      callbacks: result?.callbacks ?? [],
      droppedCallbacks: result?.droppedCallbacks ?? 0,
      unavailable: ['clientIpPacketCapture', 'hardwareTransmitTimestamp'],
    },
    reference: {
      library: provenance.library,
      version: provenance.version,
      source: result ? (direction === 'download' ? 'client' : 'server') : null,
      stopReason: success ? 'complete' : reason,
      measurementUuid: result?.measurementUuid ?? null,
      observedPartialMbps:
        !success &&
        result?.clientBytes != null &&
        result.clientSeconds != null &&
        result.clientSeconds > 0
          ? (result.clientBytes * 8) / result.clientSeconds / 1e6
          : null,
      observedPartialSource:
        !success && result?.clientBytes != null ? 'client' : null,
      observedPartialBytes: !success ? result?.clientBytes ?? null : null,
      observedPartialElapsedSeconds: !success
        ? result?.clientSeconds ?? null
        : null,
      byteThreshold: provenance.byteThreshold,
      clientBytes: result?.clientBytes ?? null,
      serverBytes: result?.serverBytes ?? null,
      elapsedSeconds: seconds ?? null,
      accounting: 'last_client_sample',
      ...(result?.serverCounterSource
        ? { serverCounterSource: result.serverCounterSource }
        : {}),
    },
  };
}
