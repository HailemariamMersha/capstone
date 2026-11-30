import { SUITE } from '../config/suiteConfig';
import { DEFAULT_SESSION_CONFIG } from '../sessions/config';
import config from '../config/public.json';
import type { MeasurementConfig } from '../sessions/types';
export const participantDefaults: MeasurementConfig = {
  ...DEFAULT_SESSION_CONFIG,
  httpEnabled: false,
  maxDurationMs: 600000,
  maxPayloadBytes: 100 * 1024 * 1024,
  minimumBatteryPercent: SUITE.allowances.batteryFloorPercent,
  serverUrl: config.probeUrl,
  icmpHost: SUITE.light.icmpHost,
  icmpBurstEnabled: true,
  tcpEnabled: true,
  tcpServerUrl: `https://${SUITE.light.tcpHost}:${SUITE.light.tcpPort}`,
  tracerouteHost: 'google.com',
  tracerouteMaxHops: SUITE.traceroute.maxHops,
  udpHost: config.udpHost,
  udpPort: config.udpPort,
  diagnosticsIntervalMs: SUITE.light.intervalMs,
  collectorVersion: config.collectorVersion,
  probeRegion: config.probeRegion,
};
