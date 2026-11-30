import type { ProbeConfig } from '../measurements/types';

export interface MeasurementConfig extends ProbeConfig {
  measurementSuiteVersion?: string;
  suiteConfig?: import('../config/suiteConfig').EffectiveSuite;
  configHash?: string;
  configVersion?: number;
  paperRegistry?: typeof import('../measurements/paperSuite').PAPER_REGISTRY;
  collectorPolicy?: typeof import('../trips/scheduler').COLLECTOR_POLICY;
  detectorPolicy?: typeof import('../trips/model').DETECTOR_POLICY;
  transferSchedule?: 'hourly-v1';
  flightPolicy?: import('../trips/model').Trip['policy'];
  mlabPolicy?: {
    consentVersion: string;
    bytePolicy?: 'time_only';
    reservationBytes: number | null;
    byteThresholdPerDirection: number | null;
    maximumPairsPerTrip: number | null;
    maximumPairsPerDay: number;
  };
  pilotTestAsnsEnabled?: boolean;
  pilotTestProviderAsns?: number[];
  groundTest?: boolean;
  tripId?: string;
  segmentIndex?: number;
  collectionMode?: 'flight_auto' | 'research_manual' | 'detector_shadow';
  flight?: import('../trips/model').FlightDetails;
  notes?: string;
  collectorVersion?: string;
  probeRegion?: string;
  /** Absent on historical sessions: retain their HTTP schedule. New UI defaults to false. */
  httpEnabled?: boolean;
  mode?: 'ndt7_reference' | 'speedchecker_reference';
  referenceByteThreshold?: number | null;
  maxDurationMs?: number;
  maxPayloadBytes?: number | null;
  minimumBatteryPercent?: number;
  icmpHost?: string;
  icmpBurstEnabled?: boolean;
  tcpEnabled?: boolean;
  /** Separate TCP endpoint; historical sessions fall back to serverUrl. */
  tcpServerUrl?: string;
  udpHost?: string;
  udpPort?: number;
  loadedLatencyEnabled?: boolean;
  diagnosticsIntervalMs?: number;
  tracerouteHost?: string;
  tracerouteMaxHops?: number;
  tracerouteProtocol?: 'icmp' | 'udp';
  rttIntervalMs: number;
  downloadIntervalMs: number;
  uploadIntervalMs: number;
}
export type ServiceStatus = {
  state: 'stopped' | 'starting' | 'running' | 'stopping';
  sessionId: string | null;
  startedAt: number | null;
  elapsedMs: number;
  heartbeatCount: number;
  lastHeartbeatAt: number | null;
  measurementCount: number;
  error: string | null;
};
export interface BackgroundExecutor {
  start(
    onHeartbeat: () => void,
    onError: (error: Error) => void,
    phase?: 'collection' | 'upload',
  ): Promise<void>;
  setPhase?(
    phase: 'collection' | 'upload',
    description?: string,
  ): Promise<void>;
  stop(): Promise<void>;
}
export interface SessionRecord {
  ownerId?: string | null;
  uploadStatus?: string;
  id: string;
  startedAt: string;
  endedAt: string | null;
  lastObservedAt: string;
  state: 'active' | 'completed' | 'interrupted';
  config: MeasurementConfig;
  resumedFromId: string | null;
  measurementCount: number;
}
