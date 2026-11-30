import { scheduleWindows } from './windows.ts';
import columnDictionary from './columnDictionary.cjs';
import { measurementOutcome } from '../measurements/outcome.ts';
type Row = Record<string, unknown>;
const object = (value: unknown): Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Row)
    : {};
const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.map(object) : [];

// Prefix spreadsheet formula characters, then apply RFC 4180 quoting.
export function csvCell(value: unknown): string {
  let text =
    value == null
      ? ''
      : typeof value === 'object'
      ? JSON.stringify(value)
      : String(value);
  if (typeof value === 'string' && /^[=+@\-\t\r\n]/.test(text))
    text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
function csv(columns: string[], records: Row[]): string {
  return (
    [
      columns.map(csvCell).join(','),
      ...records.map(row => columns.map(key => csvCell(row[key])).join(',')),
    ].join('\r\n') + '\r\n'
  );
}
const contextColumns = [
  'networkSnapshotId',
  'networkType',
  'isConnected',
  'isInternetReachable',
  'ssid',
  'bssid',
  'signalStrength',
  'batteryPercent',
  'isCharging',
  'publicIp',
  'asn',
];
function context(value: unknown): Row {
  const n = object(value);
  return { ...n, networkSnapshotId: n.id, networkType: n.type };
}
function pingOutput(raw: Row): Row {
  const callbacks = rows(raw.callbacks);
  const value = object(callbacks[callbacks.length - 1]?.value);
  return {
    nativeStatus: value.status,
    nativeRttMs: value.rtt,
    nativeReplyTtl: value.ttl,
    rawStdout: value.rawStdout,
    rawStderr: value.rawStderr,
  };
}
// Only fields exposed by our library paths. Historical native evidence stays in JSON.
const packetColumns = [
  'packetOutcome',
  'ipVersion',
  'localAddress',
  'localPort',
  'targetAddress',
  'packetTargetPort',
  'receivedSocketBytes',
  'receivedScope',
  'receivedHex',
  'icmpIdentifier',
  'icmpSequence',
  'icmpChecksum',
  'packetRawJson',
];
function packetFields(value: unknown): Row {
  const p = object(value);
  if (!Object.keys(p).length) return {};
  const r = object(p.response);
  return {
    packetOutcome: p.outcome,
    ipVersion: p.ipVersion,
    localAddress: p.localAddress,
    localPort: p.localPort,
    targetAddress: p.targetAddress ?? p.resolvedAddress,
    packetTargetPort: p.targetPort,
    probeTtl: p.probeTtl,
    replyTtl: r.replyTtl,
    responderAddress: r.responderAddress,
    receivedSocketBytes: r.receivedSocketBytes,
    receivedScope: r.receivedScope,
    receivedHex: r.receivedHex,
    icmpType: r.icmpType,
    icmpCode: r.icmpCode,
    icmpIdentifier: r.icmpIdentifier,
    icmpSequence: r.icmpSequence,
    icmpChecksum: r.icmpChecksum,
    packetRawJson: p,
  };
}
export function packetJsonLines(records: Row[]): string {
  const lines: string[] = [];
  for (const m of records) {
    const d = object(m.details),
      route = object(m.route);
    const samples = [...rows(d.samples), ...rows(route.samples)].filter(
      s => s.packet,
    );
    if (m.packet && !samples.length)
      samples.push({ sequence: 0, packet: m.packet });
    for (const s of samples)
      lines.push(
        JSON.stringify({
          sessionId: m.sessionId,
          measurementId: m.id,
          measurementType: m.type,
          sequence: s.sequence,
          hop: s.hop,
          packet: s.packet,
        }),
      );
  }
  return lines.length ? lines.join('\n') + '\n' : '';
}
const measurementColumns = columnDictionary.files['measurements.csv'].columns;
export function measurementCsv(records: Row[]): string {
  return csv(
    measurementColumns,
    records.map(m => {
      const d = object(m.details),
        summary = object(d.summary),
        route = object(m.route),
        load = object(d.load);
      const raw = object(m.raw);
      return {
        ...context(m.networkSnapshot),
        ...m,
        ...object(m.paper),
        measurementUuid: object(m.reference).measurementUuid,
        observedPartialMbps: object(m.reference).observedPartialMbps,
        observedPartialSource: object(m.reference).observedPartialSource,
        observedPartialBytes: object(m.reference).observedPartialBytes,
        observedPartialElapsedSeconds: object(m.reference)
          .observedPartialElapsedSeconds,
        cacheStatus: object(object(m.paper).cache).status,
        cacheLayers: object(object(m.paper).cache).layers,
        cacheServedBy: object(object(m.paper).cache).servedBy,
        cacheAgeSeconds: object(object(m.paper).cache).ageSeconds,
        outcome: measurementOutcome(m),
        library: raw.library ?? route.library,
        libraryVersion: raw.version ?? route.version,
        rawSource: raw.source,
        sampleCount: Array.isArray(d.samples)
          ? d.samples.length
          : Array.isArray(route.samples)
          ? route.samples.length
          : null,
        replyCount: summary.replies,
        medianMs: summary.medianMs,
        p95Ms: summary.p95Ms,
        successiveDifferenceMs: summary.successiveDifferenceMs,
        nonResponsePercent: d.nonResponsePercent,
        lossPercent: d.lossPercent,
        sentCount: d.sentCount,
        duplicateCount: d.duplicateCount,
        reorderedCount: d.reorderedCount,
        targetPort: d.targetPort,
        routeReached: route.reached,
        reachedHop: route.reachedHop,
        routeStopReason: route.stopReason,
        loadTransferredBytes: load.transferredBytes,
        loadMbps: load.value,
        ...packetFields(m.packet),
        rawRecordJson: m,
      };
    }),
  );
}
const sampleColumns = [
  'sessionId',
  'measurementId',
  'measurementType',
  'method',
  'sampleGroup',
  'sequence',
  'measurementScheduledAt',
  'measurementTimestamp',
  'sampleTimestamp',
  'observedAtMs',
  'targetHost',
  'targetPort',
  'hop',
  'probeTtl',
  'replyTtl',
  'responderAddress',
  'remote',
  'rttMs',
  'durationMs',
  'outcome',
  'errorType',
  'errorMessage',
  'icmpType',
  'icmpCode',
  'probeBytes',
  'overheadBytes',
  'library',
  'libraryVersion',
  'rawSource',
  'nativeVariant',
  'elapsedUsec',
  'errno',
  'errorInfo',
  'nativeStatus',
  'nativeRttMs',
  'nativeReplyTtl',
  'rawStdout',
  'rawStderr',
  'replyDataBase64',
  ...contextColumns,
  ...packetColumns,
  'rawSampleJson',
];
/** One row per recorded sample, including timeout/error outcomes. No invented packets. */
export function sampleCsv(records: Row[]): string {
  const samples: Row[] = [];
  for (const m of records) {
    const d = object(m.details),
      route = object(m.route),
      parentRaw = object(m.raw);
    for (const [group, values] of [
      ['probe', d.samples],
      ['baseline', d.baselineSamples],
      ['traceroute', route.samples],
    ] as const) {
      for (const s of rows(values)) {
        const raw = object(s.raw ?? m.raw),
          request = object(raw.request),
          native = object(s.rawResult);
        const trace = group === 'traceroute';
        samples.push({
          ...context(m.networkSnapshot),
          sessionId: m.sessionId,
          measurementId: m.id,
          measurementType: m.type,
          method: m.method,
          sampleGroup: group,
          sequence: s.sequence,
          measurementScheduledAt: m.scheduledAt,
          measurementTimestamp: m.timestamp,
          sampleTimestamp: s.timestamp,
          observedAtMs: s.observedAtMs,
          targetHost: m.targetHost,
          targetPort: d.targetPort,
          hop: s.hop,
          probeTtl: trace ? s.hop : request.ttl,
          replyTtl: trace ? native.ttl : s.ttl,
          responderAddress: s.address,
          remote: s.remote,
          rttMs: s.rttMs,
          durationMs: s.durationMs,
          outcome: trace
            ? s.kind
            : s.errorType ?? (s.rttMs != null ? 'reply' : 'unavailable'),
          errorType: s.errorType,
          errorMessage: s.errorMessage,
          icmpType: s.icmpType,
          icmpCode: s.icmpCode,
          probeBytes: s.probeBytes ?? request.packetSize,
          overheadBytes: s.overheadBytes,
          library: raw.library ?? parentRaw.library ?? route.library,
          libraryVersion: raw.version ?? parentRaw.version ?? route.version,
          rawSource: raw.source,
          nativeVariant: native.variant,
          elapsedUsec: native.elapsedUsec,
          errno: native.errNo,
          errorInfo: native.errInfo,
          ...pingOutput(raw),
          replyDataBase64: native.dataBase64,
          ...packetFields(s.packet ?? m.packet),
          rawSampleJson: s,
        });
      }
    }
    if (m.reference || m.speedchecker) {
      rows(parentRaw.callbacks).forEach((callback, sequence) =>
        samples.push({
          ...context(m.networkSnapshot),
          sessionId: m.sessionId,
          measurementId: m.id,
          measurementType: m.type,
          method: m.method,
          sampleGroup: 'reference_callback',
          sequence,
          measurementTimestamp: m.timestamp,
          sampleTimestamp: callback.observedAt,
          durationMs: callback.elapsedMs,
          library: parentRaw.library,
          libraryVersion: parentRaw.version,
          rawSource: parentRaw.source,
          rawSampleJson: callback,
        }),
      );
    }
    // A standalone ICMP result is itself one probe; historical records remain exportable.
    if (m.type === 'icmp_rtt' && !rows(d.samples).length) {
      samples.push({
        ...context(m.networkSnapshot),
        sessionId: m.sessionId,
        measurementId: m.id,
        measurementType: m.type,
        method: m.method,
        sampleGroup: 'probe',
        sequence: 0,
        measurementScheduledAt: m.scheduledAt,
        measurementTimestamp: m.timestamp,
        sampleTimestamp: m.timestamp,
        targetHost: m.targetHost,
        replyTtl: m.ttl,
        rttMs: m.value,
        durationMs: m.durationMs,
        outcome: m.errorType ?? (m.success ? 'reply' : 'unavailable'),
        errorType: m.errorType,
        errorMessage: m.errorMessage,
        library: parentRaw.library,
        libraryVersion: parentRaw.version,
        rawSource: parentRaw.source,
        probeTtl: object(parentRaw.request).ttl,
        probeBytes: object(parentRaw.request).packetSize,
        ...pingOutput(parentRaw),
        ...packetFields(m.packet),
        rawSampleJson: m,
      });
    }
  }
  return csv(sampleColumns, samples);
}
/** Small readable parent views share their headers with the documented dictionary. */
export function paperCsv(
  name: 'cdn.csv' | 'dns.csv',
  measurements: Row[],
): string {
  return csv(
    columnDictionary.files[name].columns,
    measurements
      .filter(
        m => m.type === (name === 'cdn.csv' ? 'cdn_fetch' : 'dns_resolver'),
      )
      .map(m => ({
        ...m,
        ...object(m.paper),
        sessionId: m.sessionId,
        measurementId: m.id,
        measurementType: m.type,
        cacheStatus: object(object(m.paper).cache).status,
        cacheLayers: object(object(m.paper).cache).layers,
        cacheServedBy: object(object(m.paper).cache).servedBy,
        cacheAgeSeconds: object(object(m.paper).cache).ageSeconds,
        sampleTimestamp: m.timestamp,
        library: object(m.raw).library,
        libraryVersion: object(m.raw).version,
        outcome: measurementOutcome(m),
        recordPath: `/measurements/${measurements.indexOf(m)}`,
      })),
  );
}
export interface ExportFile {
  name: string;
  content: string;
}
export function sessionJson(data: Row): string {
  return JSON.stringify({ ...data, exportFormatVersion: 4 }, null, 2);
}
/** Preserve every retained library callback, including failures and nonmatching datagrams. */
export function libraryCallbackJsonLines(measurements: Row[]): string {
  const output: Row[] = [];
  for (const m of measurements) {
    const sources = [
      { sequence: null as unknown, raw: m.raw },
      ...rows(object(m.details).samples).map(s => ({
        sequence: s.sequence,
        raw: s.raw,
      })),
    ];
    for (const source of sources) {
      const raw = object(source.raw);
      if (!Object.keys(raw).length) continue;
      output.push({
        sessionId: m.sessionId,
        measurementId: m.id,
        measurementType: m.type,
        sequence: source.sequence,
        kind: 'library_request',
        library: raw.library,
        version: raw.version,
        source: raw.source,
        request: raw.request,
        unavailable: raw.unavailable,
        droppedCallbacks: raw.droppedCallbacks ?? 0,
      });
      for (const callback of rows(raw.callbacks))
        output.push({
          sessionId: m.sessionId,
          measurementId: m.id,
          measurementType: m.type,
          sequence: source.sequence,
          kind: 'library_callback',
          library: raw.library,
          version: raw.version,
          ...callback,
        });
    }
  }
  return output.map(row => JSON.stringify(row) + '\n').join('');
}
/** Raw JSON is authoritative; CSVs are convenient, explicitly versioned projections. */
export function sessionExportFiles(data: Row): ExportFile[] {
  const measurements = rows(data.measurements),
    session = object(data.session);
  return [
    ...(data.trip
      ? [{ name: 'trip.json', content: JSON.stringify(data.trip, null, 2) }]
      : []),
    {
      name: 'session.json',
      content: sessionJson(data),
    },
    {
      name: 'schedule-windows.csv',
      content: csv(
        columnDictionary.files['schedule-windows.csv'].columns,
        scheduleWindows(rows(data.events)),
      ),
    },
    { name: 'measurements.csv', content: measurementCsv(measurements) },
    { name: 'samples.csv', content: sampleCsv(measurements) },
    { name: 'cdn.csv', content: paperCsv('cdn.csv', measurements) },
    { name: 'dns.csv', content: paperCsv('dns.csv', measurements) },
    { name: 'packets.jsonl', content: packetJsonLines(measurements) },
    {
      name: 'library-callbacks.jsonl',
      content: libraryCallbackJsonLines(measurements),
    },
    {
      name: 'events.csv',
      content: csv(
        ['sessionId', 'id', 'timestamp', 'kind', 'details', 'rawRecordJson'],
        rows(data.events).map(e => ({
          ...e,
          sessionId: session.id,
          rawRecordJson: e,
        })),
      ),
    },
    {
      name: 'network-context.csv',
      content: csv(
        [
          'sessionId',
          'timestamp',
          ...contextColumns,
          'contextError',
          'publicIpObservedAt',
          'rawRecordJson',
        ],
        rows(data.snapshots).map(n => ({
          ...context(n),
          sessionId: session.id,
          rawRecordJson: n,
        })),
      ),
    },
    {
      name: 'README.txt',
      content: `Capstone export format 4\n\nsession.json preserves the complete saved session, measurements, events and context.\npackets.jsonl contains each available decoded/native probe observation without aggregation.\nlibrary-callbacks.jsonl contains retained library requests, callbacks, unavailable fields and dropped counts. TCP/UDP callback timing is not kernel timing; TCP bytesRead/bytesWritten are application counters, not wire bytes.\nCSVs contain library-accessible fields and application metadata; custom socket/kernel columns are omitted. Historical native evidence remains in the original JSON. CSVs are derived views, not packet captures. rawRecordJson/rawSampleJson retain nested fields.\nRows include failures and timeouts; empty fields mean unavailable/not applicable, never zero.\nSample sequence is an application/library index, not necessarily the ICMP header sequence.\nprobeTtl (outgoing hop limit) and replyTtl (received TTL) are different.\nRTT is round-trip, not one-way or link-by-link latency. observedAtMs is native callback wall-clock time.\nReceived bytes have an explicit receivedScope. Historical raw JSON may contain nanosecond strings and native buffers; preserve their original interpretation.\nRaw callbacks contain only fields the library supplied; absent ICMP codes are never inferred.\nLibrary versions are recorded at collection where available; old records are not relabeled.\nAndroid ping stdout/stderr are text output, not original packet bytes; line endings are normalized.\nCSV cells that could be spreadsheet formulas are prefixed with an apostrophe; JSON is unchanged.\nNetwork identity and IP addresses are retained as collected. Review before distributing research data.\n`,
    },
  ];
}
