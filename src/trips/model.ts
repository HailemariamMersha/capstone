import { SUITE } from '../config/suiteConfig.ts';
import {
  PAPER_POLICY_VERSION,
  type PaperSchedule,
} from '../measurements/paperSuite.ts';
/** Versioned research policy. None of these types accepts coordinates. */
export const TRIP_POLICY = {
  version: 'flight-mlab-2026-11-02',
  evaluateMs: 30000,
  uploadMs: SUITE.storage.chunkMs,
  maximumMs: SUITE.allowances.maximumTripMs,
  disconnectMs: 600000,
  landingMs: 300000,
  transferBytes: 260 * 1048576,
  diagnosticBytes: SUITE.allowances.diagnosticBytes,
  liveUploadBytes: SUITE.allowances.liveUploadBytes,
  downloadBytes: 5000000,
  uploadBytes: 1000000,
  altitudeM: 3048,
  speedMps: 128.611,
} as const;
export const HISTORICAL_PILOT_POLICY = 'flight-pilot-uncapped-2026-11-14';
export const PREVIOUS_PILOT_POLICY_VERSION = 'flight-pilot-hourly-2026-11-20';
export const PILOT_POLICY_VERSION = 'flight-pilot-delivery-2026-11-23';
export const isHourlyPilot = (version: string) =>
  version === PILOT_POLICY_VERSION || version === PREVIOUS_PILOT_POLICY_VERSION;
export const HOURLY_TRANSFER_POLICY = 'hourly-v1';
export const PILOT_TRIP_POLICY = {
  ...TRIP_POLICY,
  version: PILOT_POLICY_VERSION,
  transferBytes: 60 * 1048576,
  downloadBytes: 500000,
  downloadTimeoutMs: 45000,
} as const;
export const PAPER_TRIP_POLICY = {
  ...PILOT_TRIP_POLICY,
  version: PAPER_POLICY_VERSION,
} as const;
export const isPaperPolicy = (version: string) =>
  version === PAPER_POLICY_VERSION ||
  version === 'flight-paper-core-2026-11-25' ||
  version === 'flight-paper-core-2026-11-29' ||
  version === 'flight-paper-core-2026-11-30-hourly';
export const uncappedMlab = (version: string) =>
  isHourlyPilot(version) || isPaperPolicy(version);
export const DETECTOR_POLICY = {
  version: 'asn-only-v1',
  confirmationMs: 30000,
  identityFreshMs: SUITE.collector.identityFreshMs,
} as const;
// Historical confidence labels remain readable; new qualification uses ASN only.
export type Confidence =
  | 'unconfirmed'
  | 'asn_matched'
  | 'network_only'
  | 'gps_supported';
export type Phase = 'watching' | 'collecting' | 'paused' | 'finished';
export interface FlightDetails {
  flightNumber?: string;
  departure?: string;
  arrival?: string;
  expectedMinutes?: number;
}
export function flightDetails(
  input: FlightDetails,
  required = false,
): FlightDetails {
  const result: FlightDetails = {};
  for (const key of ['flightNumber', 'departure', 'arrival'] as const) {
    if (input[key]?.trim()) result[key] = input[key]!.trim().slice(0, 120);
  }
  if (input.expectedMinutes != null) {
    if (
      !Number.isFinite(input.expectedMinutes) ||
      input.expectedMinutes < 1 ||
      input.expectedMinutes > 1440
    )
      throw new Error(
        'Expected flight length must be between 1 and 1440 minutes.',
      );
    result.expectedMinutes = input.expectedMinutes;
  }
  if (
    required &&
    (!result.flightNumber || !result.departure || !result.arrival)
  )
    throw new Error('Enter flight number, departure and arrival.');
  return result;
}
export interface GpsEvidence {
  observedAt: number;
  altitudeM: number | null;
  speedMps: number | null;
  horizontalAccuracyM: number | null;
  verticalAccuracyM: number | null;
  speedAccuracyMps: number | null;
  mocked: boolean;
  ageMs: number | null;
  altitudeReference: 'WGS84';
}
export interface Signal {
  state: 'positive' | 'negative' | 'unknown';
  observedAt: number | null;
  reason: string;
}
export interface Evidence {
  detectorPolicyVersion?: string;
  qualificationSource?: 'provider_asn' | 'ground_test_asn' | null;
  at: number;
  networkKey: string | null;
  asn: Signal;
  ssid: Signal;
  gps: Signal;
  provider: string | null;
  confidence: Confidence;
  gpsDetails: GpsEvidence | null;
}
export interface Trip {
  measurementSuiteVersion?: string;
  suiteConfig?: import('../config/suiteConfig').EffectiveSuite;
  configHash?: string;
  configVersion?: number;
  roundPlan?: import('./roundPlan').RoundPlan;
  paperSchedule?: PaperSchedule;
  pilotTestAsnsEnabled?: boolean;
  /** Local-only uncertain CDN body reservations; never in the trip manifest. */
  contentReservations?: Record<string, number>;
  /** Local-only live request reservations. Never included in tripManifest(). */
  uploadReservations?: Record<string, number>;
  /** Retired evidence stays exportable locally and never enters automatic sync. */
  removedFromStudy?: boolean;
  groundTest?: boolean;
  mlabUsage?: {
    downloadClientBytes: number | null;
    uploadClientBytes: number | null;
  };
  detectorPolicy?: typeof DETECTOR_POLICY;
  collectorPolicy?: string;
  transferSchedule?: typeof HOURLY_TRANSFER_POLICY;
  segmentHealth?: import('./scheduler').SegmentHealth;
  pendingControlEvents?: { kind: string; details: Record<string, unknown> }[];
  transferFailures?: { download: number; upload: number };
  pendingTransferPair?: {
    scheduledAt: number;
    directions: ('download' | 'upload')[];
  };
  uploadedRevision?: number;
  /** Optional for historical trips, which never acquire automatic M-Lab tests. */
  mlab?: {
    consentVersion: string;
    dueAt: number | null;
    reserved: boolean;
    status: string;
  };
  id: string;
  ownerId: string;
  revision: number;
  startedAt: number;
  endedAt: number | null;
  phase: Phase;
  state: 'active' | 'completed' | 'interrupted';
  reason: string | null;
  flight: FlightDetails;
  policy: Omit<
    typeof TRIP_POLICY,
    'version' | 'transferBytes' | 'downloadBytes'
  > & {
    version: string;
    transferBytes: number;
    downloadBytes: number;
    downloadTimeoutMs?: number;
  };
  segmentCount: number;
  firstQualifiedAt: number | null;
  candidateAt: number | null;
  candidateKey: string | null;
  qualifiedKey: string | null;
  disconnectedAt: number | null;
  lowSpeedAt: number | null;
  airborneSeen: boolean;
  evidence: Evidence | null;
  used: { transfers: number; diagnostics: number; uploads: number };
  transferPairs: number;
  nextTransferAt: number | null;
  nextUploadAt: number;
  due: Record<string, number>;
  shadow: boolean;
}
export const PROVIDERS: Record<number, string> = {
  14593: 'Starlink',
  31515: 'Inmarsat',
  22351: 'Intelsat',
  64294: 'Panasonic',
  206433: 'SITA',
  40306: 'ViaSat',
};
export const PILOT_TEST_PROVIDERS: Readonly<Record<number, string>> = {
  5384: 'TEST Etisalat',
};
const airline =
  /^(QatarWiFi|EmiratesWiFi|FlyFi|EtihadWi-Fi|AirFranceWi-Fi|KLMWiFi)$/i;
const signal = (
  valid: boolean | null,
  at: number | null,
  reason: string,
): Signal => ({
  state: valid == null ? 'unknown' : valid ? 'positive' : 'negative',
  observedAt: at,
  reason,
});
export function evaluate(input: {
  now: number;
  networkKey: string | null;
  ssid: string | null;
  asn: number | null;
  identityAt: number | null;
  identityReason?: string;
  gps: GpsEvidence | null;
  allowTestAsns?: boolean;
}): Evidence {
  const { now, networkKey, gps } = input;
  const identityFresh =
    !!networkKey &&
    input.identityAt != null &&
    now >= input.identityAt &&
    now - input.identityAt <= DETECTOR_POLICY.identityFreshMs;
  const validAsn =
    input.asn != null &&
    Number.isSafeInteger(input.asn) &&
    input.asn > 0 &&
    input.asn <= 4294967295;
  const provider =
    identityFresh && validAsn
      ? PROVIDERS[input.asn!] ??
        (input.allowTestAsns ? PILOT_TEST_PROVIDERS[input.asn!] : null) ??
        null
      : null;
  const asn = signal(
    identityFresh && validAsn ? !!provider : null,
    input.identityAt,
    identityFresh && validAsn
      ? 'provider_registry'
      : input.identityReason ?? 'identity_unavailable_or_stale',
  );
  const ssid = signal(
    networkKey && input.ssid
      ? airline.test(input.ssid.replace(/^"|"$/g, ''))
      : null,
    networkKey ? now : null,
    'airline_ssid_pattern',
  );
  const gpsValid =
    gps &&
    gps.ageMs != null &&
    now >= gps.observedAt &&
    now - gps.observedAt + gps.ageMs <= 60000 &&
    !gps.mocked &&
    gps.altitudeM != null &&
    gps.speedMps != null &&
    gps.horizontalAccuracyM != null &&
    gps.horizontalAccuracyM <= 200;
  const gs = signal(
    gpsValid
      ? gps.altitudeM! > TRIP_POLICY.altitudeM &&
          gps.speedMps! > TRIP_POLICY.speedMps
      : null,
    gps?.observedAt ?? null,
    gpsValid ? 'WGS84_altitude_and_speed' : 'fix_unavailable_invalid_or_stale',
  );
  return {
    detectorPolicyVersion: DETECTOR_POLICY.version,
    qualificationSource: provider
      ? PROVIDERS[input.asn!]
        ? 'provider_asn'
        : 'ground_test_asn'
      : null,
    at: now,
    networkKey,
    asn,
    ssid,
    gps: gs,
    provider,
    gpsDetails: gps,
    confidence: asn.state === 'positive' ? 'asn_matched' : 'unconfirmed',
  };
}
export function transition(trip: Trip, evidence: Evidence): Trip {
  const t: Trip = {
    ...trip,
    detectorPolicy: trip.detectorPolicy ?? DETECTOR_POLICY,
    evidence,
    ...(trip.groundTest || evidence.qualificationSource === 'ground_test_asn'
      ? { groundTest: true }
      : {}),
  };
  const now = evidence.at;
  if (t.phase === 'finished') return t;
  if (
    t.qualifiedKey &&
    (t.qualifiedKey !== evidence.networkKey ||
      evidence.asn.state === 'negative')
  )
    t.qualifiedKey = null;
  if (evidence.asn.state === 'positive') {
    if (t.candidateKey !== evidence.networkKey || t.candidateAt == null) {
      t.candidateKey = evidence.networkKey;
      t.candidateAt = now;
    }
    if (now - t.candidateAt >= DETECTOR_POLICY.confirmationMs) {
      t.qualifiedKey = evidence.networkKey;
      t.firstQualifiedAt ??= now;
      if (!isPaperPolicy(t.policy.version)) t.nextTransferAt ??= now + 300000;
    }
  } else {
    t.candidateAt = null;
    t.candidateKey = null;
  }
  if (t.qualifiedKey && t.qualifiedKey === evidence.networkKey) {
    t.phase = 'collecting';
    t.disconnectedAt = null;
  } else {
    t.phase = t.firstQualifiedAt == null ? 'watching' : 'paused';
    if (t.firstQualifiedAt != null) t.disconnectedAt ??= now;
  }
  // ASN cannot establish an airborne aircraft or infer its landing.
  t.lowSpeedAt = null;
  const reason =
    now - t.startedAt >= TRIP_POLICY.maximumMs
      ? 'safety_ceiling'
      : t.disconnectedAt != null &&
        now - t.disconnectedAt >= TRIP_POLICY.disconnectMs
      ? 'qualifying_network_unavailable_after_qualification'
      : null;
  return reason
    ? { ...t, state: 'completed', phase: 'finished', endedAt: now, reason }
    : t;
}
export function reserve(
  trip: Trip,
  category: keyof Trip['used'],
  bytes: number,
): boolean {
  const cap =
    category === 'transfers'
      ? trip.policy.transferBytes
      : category === 'diagnostics'
      ? TRIP_POLICY.diagnosticBytes
      : TRIP_POLICY.liveUploadBytes;
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    trip.used[category] + bytes > cap
  )
    return false;
  trip.used[category] += bytes;
  return true;
}
export function reservePair(
  trip: Trip,
  now: number,
  directions: ('download' | 'upload')[] = ['download', 'upload'],
): boolean {
  if (
    isPaperPolicy(trip.policy.version) ||
    trip.nextTransferAt == null ||
    now < trip.nextTransferAt ||
    trip.transferPairs >= 10
  )
    return false;
  const interval = transferInterval(trip);
  trip.nextTransferAt +=
    (Math.floor((now - trip.nextTransferAt) / interval) + 1) * interval;
  if (
    !directions.length ||
    !reserve(
      trip,
      'transfers',
      directions.reduce(
        (n, type) =>
          n +
          (type === 'download'
            ? trip.policy.downloadBytes
            : trip.policy.uploadBytes),
        0,
      ),
    )
  )
    return false;
  trip.transferPairs++;
  return true;
}
export function reserveContent(
  trip: Trip,
  key: string,
  bytes: number,
): boolean {
  const reserved = Object.values(trip.contentReservations ?? {}).reduce(
    (a, b) => a + b,
    0,
  );
  if (
    !Number.isSafeInteger(bytes) ||
    bytes < 0 ||
    trip.used.transfers + reserved + bytes > trip.policy.transferBytes
  )
    return false;
  (trip.contentReservations ??= {})[key] = bytes;
  return true;
}
export function settleContent(
  trip: Trip,
  key: string,
  observed: number | null,
) {
  const limit = trip.contentReservations?.[key];
  if (limit === undefined) return;
  trip.used.transfers +=
    observed == null
      ? limit
      : Math.min(limit, Math.max(0, Math.ceil(observed)));
  delete trip.contentReservations![key];
}

/** Historical trips retain their original duration-based spacing. */
export function transferInterval(trip: Trip): number {
  return trip.transferSchedule === HOURLY_TRANSFER_POLICY
    ? 3600000
    : Math.max(300000, ((trip.flight.expectedMinutes ?? 1440) * 60000) / 10);
}
