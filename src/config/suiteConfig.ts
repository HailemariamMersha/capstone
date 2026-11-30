import type bundledShape from './suite.json';
import bundledData from './suiteData.cjs';
const bundled = bundledData as typeof bundledShape;
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer } from 'buffer';

export type SuiteConfig = typeof bundled;
export type MlabProfile = keyof SuiteConfig['mlab']['profiles'];
export type EffectiveSuite = SuiteConfig & {
  environment?: {
    probeUrl: string;
    udpHost: string;
    udpPort: number;
    probeRegion: string;
  };
};
/** Sorted object keys, preserved array order; identical in Hermes and Node. */
export function configHash(value: unknown): string {
  const canonical = JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map(key => [key, item[key]]),
        )
      : item,
  );
  return Buffer.from(sha256(Buffer.from(canonical, 'utf8'))).toString('hex');
}
const integer = (name: string, value: unknown, min: number, max: number) => {
  if (
    !Number.isSafeInteger(value) ||
    Number(value) < min ||
    Number(value) > max
  )
    throw new Error(`Invalid suite ${name}: expected integer ${min}..${max}`);
};
export function validateSuite(value: unknown): SuiteConfig {
  const s = value as SuiteConfig;
  if (!s || typeof s !== 'object') throw new Error('Suite must be an object');
  for (const key of [
    'suiteVersion',
    'policyVersion',
    'consentVersion',
  ] as const)
    if (typeof s[key] !== 'string' || !s[key].length || s[key].length > 100)
      throw new Error(`Invalid suite ${key}`);
  integer('configVersion', s.configVersion, 1, 100000);
  if (
    typeof s.collector?.version !== 'string' ||
    !s.collector.version.length ||
    s.collector.version.length > 100
  )
    throw new Error('Invalid collector version');
  if (
    typeof s.cdn?.content?.version !== 'string' ||
    !s.cdn.content.version.length ||
    s.cdn.content.version.length > 100
  )
    throw new Error('Invalid content version');
  integer('round.intervalMs', s.round?.intervalMs, 300000, 3600000);
  integer('round.maxLatenessMs', s.round.maxLatenessMs, 0, 90000);
  integer('storage.chunkMs', s.storage?.chunkMs, 300000, 3600000);
  integer('light.intervalMs', s.light?.intervalMs, 15000, 3600000);
  for (const key of ['icmp_burst', 'udp_echo', 'tcp_connect'] as const) {
    integer(`light.deadlineMs.${key}`, s.light.deadlineMs?.[key], 3000, 60000);
    integer(
      `light.offsetsMs.${key}`,
      s.light.offsetsMs?.[key],
      0,
      s.light.intervalMs - 1,
    );
  }
  integer('icmpCount', s.light.icmpCount, 1, 20);
  integer('udpCount', s.light.udpCount, 1, 20);
  // CPSUDP1 is an existing exact-length server protocol, not an arbitrary echo.
  integer('udpBytes', s.light.udpBytes, 128, 128);
  integer('sampleSpacingMs', s.light.sampleSpacingMs, 100, 2000);
  const host = (h: unknown) => {
    if (typeof h !== 'string' || !/^[a-zA-Z0-9:][a-zA-Z0-9.:-]{0,252}$/.test(h))
      throw new Error('Invalid suite host');
  };
  host(s.light.icmpHost);
  host(s.light.tcpHost);
  host(s.light.control.host);
  host(s.resolver.domain);
  integer('tcpPort', s.light.tcpPort, 1, 65535);
  integer('control.tcpPort', s.light.control.tcpPort, 1, 65535);
  for (const offset of Object.values(s.light.offsetsMs))
    integer('light offset', offset, 0, s.light.intervalMs - 1);
  integer(
    'control.offsetMs',
    s.light.control.offsetMs,
    0,
    s.round.intervalMs - 30000,
  );
  integer('resolver.limitBytes', s.resolver.limitBytes, 1, 65536);
  integer('resolver.timeoutMs', s.resolver.timeoutMs, 1000, 30000);
  integer(
    'resolver.offsetMs',
    s.resolver.offsetMs,
    0,
    s.round.intervalMs - s.resolver.timeoutMs,
  );
  integer('traceroute.maxHops', s.traceroute.maxHops, 1, 30);
  if (!['icmp', 'udp'].includes(s.traceroute.protocol))
    throw new Error('Invalid default traceroute protocol');
  integer('traceroute.probesPerHop', s.traceroute.probesPerHop, 1, 3);
  integer('traceroute.probeBytes', s.traceroute.probeBytes, 32, 128);
  integer(
    'traceroute.perProbeTimeoutMs',
    s.traceroute.perProbeTimeoutMs,
    100,
    3000,
  );
  integer('traceroute.deadlineMs', s.traceroute.deadlineMs, 1000, 90000);
  integer('cdn.timeoutMs', s.cdn.timeoutMs, 1000, 90000);
  integer('cdn.limitBytes', s.cdn.limitBytes, 1, 1048576);
  if (!/^[a-f0-9]{64}$/.test(s.cdn.content.sha256))
    throw new Error('Invalid content SHA-256');
  integer('content.bytes', s.cdn.content.bytes, 1, s.cdn.limitBytes);
  for (const [name, group, timeout] of [
    ['traceroute', s.traceroute, s.traceroute.deadlineMs],
    ['cdn', s.cdn, s.cdn.timeoutMs],
  ] as const) {
    if (
      !Array.isArray(group.targets) ||
      !group.targets.length ||
      group.targets.length > 10
    )
      throw new Error(`Invalid ${name} target count`);
    if (new Set(group.targets.map(t => t.id)).size !== group.targets.length)
      throw new Error('Duplicate target ID');
    integer(`${name}.spacingMs`, group.spacingMs, 30000, s.round.intervalMs);
    integer(
      `${name}.firstOffsetMs`,
      group.firstOffsetMs,
      0,
      s.round.intervalMs -
        (group.targets.length - 1) * group.spacingMs -
        timeout,
    );
  }
  for (const t of s.traceroute.targets) {
    host(t.host);
    if (!['icmp', 'udp'].includes(t.protocol))
      throw new Error('Invalid traceroute protocol');
    if (!['literal', 'hostname'].includes(t.mode))
      throw new Error('Invalid target mode');
  }
  for (const t of s.cdn.targets) {
    const url = new URL(t.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash)
      throw new Error('CDN targets require credential-free HTTPS');
  }
  if (!['spread4', 'hourly'].includes(s.mlab.profile))
    throw new Error('Invalid M-Lab profile');
  if (s.mlab.profile === 'hourly' && !s.consentVersion.includes('hourly'))
    throw new Error('Hourly M-Lab requires an hourly consent version');
  for (const [name, p] of Object.entries(s.mlab.profiles)) {
    integer('everyRounds', p.everyRounds, 1, 96);
    integer(
      'initialSpacingRounds',
      p.initialSpacingRounds ?? p.everyRounds,
      1,
      p.everyRounds,
    );
    integer(
      'initialMinSpacingMs',
      p.initialMinSpacingMs ?? p.minSpacingMs,
      name === 'hourly' ? 1800000 : 21300000,
      p.minSpacingMs,
    );
    integer('maxRunsPer24h', p.maxRunsPer24h, 1, name === 'spread4' ? 4 : 16);
    integer(
      'minSpacingMs',
      p.minSpacingMs,
      name === 'spread4' ? 21300000 : 3300000,
      86400000,
    );
    if (
      (p.initialSpacingRounds ?? p.everyRounds) * s.round.intervalMs <
      (p.initialMinSpacingMs ?? p.minSpacingMs)
    )
      throw new Error(
        'Initial M-Lab schedule is shorter than its minimum spacing',
      );
  }
  const w = s.mlab.window;
  integer('window.startOffsetMs', w.startOffsetMs, 0, s.round.intervalMs);
  integer(
    'window.endOffsetMs',
    w.endOffsetMs,
    w.startOffsetMs + 1000,
    s.round.intervalMs,
  );
  integer('window.watchdogMs', w.watchdogMs, 1000, 60000);
  integer('window.cleanupGuardMs', w.cleanupGuardMs, 2000, 15000);
  integer('window.launchJitterMs', w.launchJitterMs, 0, 15000);
  if (
    w.watchdogMs + w.cleanupGuardMs + w.launchJitterMs >
    w.endOffsetMs - w.startOffsetMs
  )
    throw new Error('M-Lab watchdog, cleanup and jitter do not fit window');
  integer('orphanAfterMs', s.mlab.orphanAfterMs, 120000, 600000);
  integer('maxDirectionStartsPer24h', s.mlab.maxDirectionStartsPer24h, 2, 36);
  integer('heavySpacingMs', s.collector.heavySpacingMs, 30000, 300000);
  integer('minimumIdleMs', s.upload.minimumIdleMs, 10000, 60000);
  integer('upload.maxStepMs', s.upload.maxStepMs, 1000, 15000);
  integer('upload.guardMs', s.upload.guardMs, 2000, 10000);
  integer('upload.maxRecords', s.upload.maxRecords, 1, 200);
  integer(
    'upload.decodedTargetBytes',
    s.upload.decodedTargetBytes,
    1024,
    524288,
  );
  for (const [key, min, max] of [
    ['toleranceMs', 0, 2000],
    ['gapMs', 60000, 600000],
    ['timingGapToleranceMs', 0, 10000],
    ['identityTimeoutMs', 1000, 30000],
    ['identityRetryMs', 5000, 60000],
    ['identityRefreshMs', 30000, 300000],
    [
      'identityFreshMs',
      s.collector.identityRefreshMs + s.collector.identityTimeoutMs,
      600000,
    ],
    ['uploadPauseMs', 1000, 60000],
    ['boundaryGraceMs', 0, 10000],
  ] as const)
    integer(`collector.${key}`, s.collector[key], min, max);
  integer('allowances.cdnBytes', s.allowances.cdnBytes, 1, 60 * 1048576);
  integer(
    'allowances.diagnosticBytes',
    s.allowances.diagnosticBytes,
    1,
    20 * 1048576,
  );
  integer(
    'allowances.liveUploadBytes',
    s.allowances.liveUploadBytes,
    1,
    20 * 1048576,
  );
  integer(
    'allowances.batteryFloorPercent',
    s.allowances.batteryFloorPercent,
    15,
    50,
  );
  integer(
    'allowances.maximumTripMs',
    s.allowances.maximumTripMs,
    300000,
    86400000,
  );
  for (const t of [...s.traceroute.targets, ...s.cdn.targets, s.light.control])
    if (!/^[a-z][a-z0-9_]{0,49}$/.test(t.id))
      throw new Error('Invalid target identifier');
  for (const t of [...s.traceroute.targets, ...s.cdn.targets])
    if (
      typeof t.label !== 'string' ||
      t.label.length < 1 ||
      t.label.length > 100
    )
      throw new Error('Invalid target label');
  return JSON.parse(JSON.stringify(s)) as SuiteConfig;
}
export const SUITE = validateSuite(bundled);
export function loadSuite(
  candidate?: unknown,
  rejected?: (reason: string) => void,
): SuiteConfig {
  try {
    return validateSuite(candidate ?? SUITE);
  } catch (error) {
    rejected?.(String(error));
    return validateSuite(SUITE);
  }
}
export function resolveSuite(
  environment: NonNullable<EffectiveSuite['environment']>,
): EffectiveSuite {
  return { ...loadSuite(), environment: { ...environment } };
}
