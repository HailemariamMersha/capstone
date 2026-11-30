import type { NetworkSnapshot } from '../network/types';

export type HttpProbeType = 'http_rtt' | 'download' | 'upload';
export type DiagnosticType =
  | 'icmp_burst'
  | 'tcp_connect'
  | 'udp_echo'
  | 'loaded_download'
  | 'loaded_upload'
  | 'traceroute';
export type ProbeType =
  | HttpProbeType
  | 'icmp_rtt'
  | DiagnosticType
  | 'ndt7_download'
  | 'ndt7_upload'
  | 'cdn_fetch'
  | 'dns_resolver'
  | 'speedchecker_latency'
  | 'speedchecker_download'
  | 'speedchecker_upload';
export type ProbeErrorType =
  | 'timeout'
  | 'cancelled'
  | 'network'
  | 'http'
  | 'invalid_response'
  | 'invalid_config'
  | 'interrupted'
  | 'skipped';
export interface ProbeConfig {
  streamDownloads?: boolean;
  serverUrl: string;
  timeoutMs: number;
  downloadBytes: number;
  uploadBytes: number;
}
export interface Measurement {
  targetId?: string;
  targetRole?: 'primary' | 'fixed_control';
  targetMode?: 'literal' | 'hostname';
  resolvedAddress?: string | null;
  roundId?: string;
  resolutionMs?: number | null;
  paper?: {
    suiteVersion: string;
    provider?: string;
    url?: string;
    bodyBytes: number | null;
    chargedBytes?: number;
    byteLimit: number;
    bodyComplete: boolean;
    contentMatches: boolean | null;
    sha256?: string | null;
    dnsLookupMs: number | null;
    tcpConnectMs: number | null;
    tlsHandshakeMs: number | null;
    responseHeadersAfterMs: number | null;
    bodyReadMs: number | null;
    totalMs: number;
    remoteAddress: string | null;
    httpVersion: string | null;
    headers: Record<string, string>;
    edgeCodes: string[];
    cache?: ReturnType<typeof import('./cache').parseCache>;
    configuredDnsServers?: string[];
    observedResolverIp?: string | null;
    resolverStatus?: string | null;
    resolverUnavailableReason?: string | null;
    privateDnsActive?: boolean | null;
  };
  /** App interruption cause, separate from a network timeout/failure. */
  interruptionReason?: string;
  scheduledAt?: string;
  scheduling?: {
    scheduledAt: string;
    startedAt: string;
    callbackAt: string;
    saveRequestedAt: string;
    timingValid: boolean;
    reportedValue: number | null;
    latenessMs: number;
    wallDurationMs: number;
    startElapsedRealtimeMs: number | null;
    endElapsedRealtimeMs: number | null;
  };
  transfer?: {
    stage: string;
    observedBytes: number | null;
    bytesScope: string;
    timeoutMs: number;
    headersAfterMs?: number;
    wallDurationMs: number;
  };
  id: string;
  sessionId: string;
  timestamp: string;
  type: ProbeType;
  durationMs: number;
  value: number | null;
  unit: 'ms' | 'Mbps' | 'hops';
  success: boolean;
  errorType: ProbeErrorType | null;
  errorMessage: string | null;
  httpStatus: number | null;
  requestedBytes: number | null;
  transferredBytes: number | null;
  probeServer: string;
  probeRegion: string | null;
  networkSnapshot: NetworkSnapshot | null;
  targetHost?: string;
  ttl?: number | null;
  method?: string;
  raw?: RawProbeOutput;
  packet?: PacketObservation;
  details?: DiagnosticDetails;
  route?: {
    library: 'icmpenguin' | 'capstone-linux-sockets';
    version: string;
    protocol: 'udp' | 'icmp';
    maxHops: number;
    probesPerHop: number;
    probeBytes: number;
    timeoutPerProbeMs: number;
    deadlineMs: number;
    reached: boolean;
    reachedHop: number | null;
    complete: boolean;
    stopReason: string;
    samples: TraceSample[];
  };
  reference?: {
    library: '@m-lab/ndt7' | 'ndt7-client-android';
    version: string;
    source: 'client' | 'server' | null;
    stopReason: string;
    byteThreshold: number | null;
    clientBytes: number | null;
    serverBytes: number | null;
    elapsedSeconds: number | null;
    accounting: 'last_client_sample';
    measurementUuid?: string | null;
    runId?: string;
    profile?: string;
    chargedBytes?: number | null;
    ledgerUncertain?: boolean | null;
    observedPartialMbps?: number | null;
    observedPartialSource?: 'client' | null;
    observedPartialBytes?: number | null;
    observedPartialElapsedSeconds?: number | null;
    serverCounterSource?: 'app_info' | 'tcp_info' | null;
  };
  speedchecker?: {
    sdkVersion: string;
    stopReason: string;
    cleanupConfirmed: boolean;
    thresholdMb: number;
    downloadMb: number | null;
    uploadMb: number | null;
    downloadMbps: number | null;
    uploadMbps: number | null;
    pingMs: number | null;
    jitterMs: number | null;
  };
}

export interface TraceSample {
  packet?: PacketObservation;
  observedAtMs?: number;
  rawResult?: Record<string, unknown>;
  hop: number;
  sequence: number;
  remote: string;
  address: string | null;
  kind:
    | 'reply'
    | 'timeout'
    | 'port_unreachable'
    | 'host_unreachable'
    | 'network_unreachable'
    | 'time_exceeded'
    | 'icmp_error'
    | 'error';
  rttMs: number | null;
  probeBytes: number;
  overheadBytes: number;
  icmpType: number | null;
  icmpCode: number | null;
}

export interface ProbeSample {
  sequence: number;
  timestamp: string;
  rttMs: number | null;
  errorType: ProbeErrorType | null;
  ttl?: number | null;
  durationMs?: number;
  errorMessage?: string | null;
  raw?: RawProbeOutput;
  packet?: PacketObservation;
}

/** Library/application observations, not a PCAP or a claim of wire-level access. */
export interface RawProbeOutput {
  library: string;
  version: string;
  source: string;
  request: Record<string, unknown>;
  callbacks: { observedAt: string; elapsedMs: number; value: unknown }[];
  droppedCallbacks?: number;
  unavailable: string[];
}
export interface LatencySummary {
  replies: number;
  medianMs: number | null;
  p95Ms: number | null;
  /** Mean absolute difference of adjacent successful samples; never bridges a failure. */
  successiveDifferenceMs: number | null;
}
export interface DiagnosticDetails {
  protocolVersion: 1;
  samples: ProbeSample[];
  summary: LatencySummary;
  requestedCount?: number;
  complete?: boolean;
  nonResponsePercent?: number | null;
  sentCount?: number;
  duplicateCount?: number;
  reorderedCount?: number;
  lossPercent?: number | null;
  targetPort?: number;
  baselineSamples?: ProbeSample[];
  baselineSummary?: LatencySummary;
  load?: Measurement;
  loadedOverlapCount?: number;
}

/** Exact native socket observations; unknown fields remain preserved for future analysis. */
export interface PacketObservation extends Record<string, unknown> {
  runId: string;
  outcome: string;
  targetAddress?: string;
  resolvedAddress?: string;
  errorMessage?: string;
  connectDurationUs?: number;
  sentSocketBytes?: number;
  ipVersion?: number;
  tcpInfoAfter?: {
    tcpi_rtt?: number;
    tcpi_total_retrans?: number;
    [key: string]: unknown;
  };
  response?: {
    icmpSequence?: number;
    elapsedUs?: number;
    replyTtl?: number;
    responderAddress?: string;
    icmpType?: number;
    icmpCode?: number;
    extendedError?: { origin?: number; [key: string]: unknown };
    [key: string]: unknown;
  };
}
