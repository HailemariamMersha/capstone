import { NativeModules } from 'react-native';
import { SUITE, type MlabProfile } from '../config/suiteConfig';
export interface FrequencyEntry {
  id: string;
  at: number;
  ageMs: number;
  expiresAt: number;
  status: string;
  pending: boolean;
  migrated: boolean;
  groundTest?: boolean | null;
  directionStarts: number;
  observedDownloadBytes: number | null;
  observedUploadBytes: number | null;
  legacyChargedBytes?: number;
  tripId?: string | null;
  roundIndex?: number | null;
}
export interface FrequencyLedger {
  ledgerVersion: number;
  capturedAt: number;
  profile: MlabProfile;
  allowed: boolean;
  reason: string;
  usedPairs: number;
  maxPairs: number;
  minSpacingMs: number;
  maxDirectionStarts: number;
  nextEligibleAt: number | null;
  entries: FrequencyEntry[];
  byteAccounting: string;
}
const natural = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0;
export function parseLedger(value: unknown): FrequencyLedger {
  const v = value as FrequencyLedger;
  if (
    !v ||
    v.ledgerVersion !== 3 ||
    !natural(v.capturedAt) ||
    !['hourly', 'spread4'].includes(v.profile) ||
    typeof v.allowed !== 'boolean' ||
    typeof v.reason !== 'string' ||
    v.reason.length > 100 ||
    ![v.usedPairs, v.maxPairs, v.minSpacingMs, v.maxDirectionStarts].every(
      natural,
    ) ||
    (v.nextEligibleAt != null && !natural(v.nextEligibleAt)) ||
    !Array.isArray(v.entries) ||
    v.entries.length > 256
  )
    throw new Error('Invalid frequency history');
  for (const e of v.entries) {
    if (
      typeof e.id !== 'string' ||
      e.id.length > 256 ||
      ![e.at, e.ageMs, e.expiresAt].every(natural) ||
      typeof e.status !== 'string' ||
      e.status.length > 80 ||
      [
        e.observedDownloadBytes,
        e.observedUploadBytes,
        e.legacyChargedBytes,
      ].some(n => n != null && !natural(n))
    )
      throw new Error('Invalid frequency entry');
  }
  return v;
}
export async function frequencyLedger(
  profile: MlabProfile = SUITE.mlab.profile as MlabProfile,
  window?: { tripId: string; roundIndex: number },
): Promise<FrequencyLedger | null> {
  if (!NativeModules.CapstoneNdt7?.admission) return null;
  return parseLedger(
    JSON.parse(
      await (window && NativeModules.CapstoneNdt7.admissionForWindow
        ? NativeModules.CapstoneNdt7.admissionForWindow(
            profile,
            window.tripId,
            window.roundIndex,
          )
        : NativeModules.CapstoneNdt7.admission(profile)),
    ),
  );
}
