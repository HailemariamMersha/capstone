import { targetDescription } from '../../src/measurements/target';
export type TripSummary = {
  receivedSegments: number;
  receivedRecords: number;
  expectedRecords: number;
  measurements: number;
  failures: number;
  interruptions?: number;
  protocols: ProtocolSummary[];
  mlabUsage?: {
    directionRecords: number;
    knownDirections: number;
    knownClientPayloadBytes: number;
    accountingComplete: boolean;
  };
  targetResults?: ProtocolSummary[];
  paperTargets?: {
    type: string;
    targetId: string;
    target?: string;
    provider?: string;
    attempts: number;
    successful: number;
    reached: number;
    medianPhasesMs: Record<string, number>;
  }[];
  resolvers?: {
    timestamp?: string;
    measurementId?: string;
    success?: boolean;
    configuredDnsServers?: string[];
    observedResolverIp?: string | null;
    resolverStatus?: string | null;
    resolverUnavailableReason?: string | null;
    privateDnsActive?: boolean | null;
  }[];
};
type ProtocolSummary = {
  timingExcluded?: number;
  type: string;
  targetRole?: string | null;
  targetHost?: string | null;
  targetPort?: number | null;
  skipped?: number;
  attempts: number;
  successful: number;
  failed: number;
  interrupted?: number;
  timeouts: number;
  capped: number;
  incompleteBursts: number;
  reached: number;
  sampleCount: number;
  replies: number;
  medianMs: number | null;
  medianMbps?: number | null;
};
const count = (n: number) => n.toLocaleString();
function elapsed(start: number, end: number | null) {
  if (end == null) return 'In progress · last reported';
  const minutes = Math.floor(Math.max(0, end - start) / 60000);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
function outcome(m: ProtocolSummary, noun: string) {
  const parts = [`${count(m.successful)}/${count(m.attempts)} ${noun}`];
  if (m.skipped) parts.push(`${count(m.skipped)} opportunities skipped`);
  if (m.timeouts) parts.push(`${count(m.timeouts)} timed out`);
  if (m.capped) parts.push(`${count(m.capped)} capped / partial`);
  if (m.interrupted) parts.push(`${count(m.interrupted)} interrupted`);
  if (m.timingExcluded)
    parts.push(
      `${count(m.timingExcluded)} timing excluded after a collection gap`,
    );
  const other = Math.max(0, m.failed - m.timeouts - m.capped);
  if (other)
    parts.push(`${count(other)} other ${other === 1 ? 'error' : 'errors'}`);
  const unknown = m.attempts - m.successful - m.failed - (m.interrupted ?? 0);
  if (unknown > 0) parts.push(`${count(unknown)} outcomes unavailable`);
  return parts.join('; ');
}
function results(m: ProtocolSummary | undefined) {
  if (m?.skipped && !m.attempts)
    return `${count(
      m.skipped,
    )} scheduled opportunities skipped before dispatch; no speed result.`;
  if (!m?.attempts) return 'Not collected in received segments';
  if (
    m.type === 'icmp_burst' ||
    m.type === 'icmp_rtt' ||
    m.type === 'udp_echo'
  ) {
    const samples = m.incompleteBursts
      ? `${count(m.replies)} replies in ${count(
          m.sampleCount,
        )} saved samples; ${count(m.incompleteBursts)} incomplete ${
          m.incompleteBursts === 1 ? 'burst' : 'bursts'
        }`
      : `${count(m.replies)}/${count(m.sampleCount)} recorded probes replied`;
    return `${samples}. ${outcome(
      m,
      m.type === 'icmp_rtt' ? 'attempts succeeded' : 'bursts succeeded',
    )}.`;
  }
  if (m.type === 'traceroute')
    return `${count(m.reached)}/${count(
      m.attempts,
    )} traces reported reaching the destination; ${count(m.replies)}/${count(
      m.sampleCount,
    )} saved hop probes returned RTT.`;
  return outcome(
    m,
    m.type === 'tcp_connect' ? 'connections succeeded' : 'tests completed',
  );
}
export function TripMeasurementSummary({
  summary,
  startedAt,
  endedAt,
}: {
  summary: TripSummary | undefined;
  startedAt: number;
  endedAt: number | null;
}) {
  if (!summary)
    return (
      <p className="muted text-sm">
        Measurement summary unavailable. Open a segment to inspect its evidence.
      </p>
    );
  const byType = new Map(
    summary.protocols
      .filter(m => m.targetRole !== 'fixed_control')
      .map(m => [m.type, m]),
  );
  for (const m of summary.protocols.filter(
    m => m.targetRole === 'fixed_control',
  ))
    byType.set(`${m.type}:fixed_control`, m);
  const rows: [string, string][] = [
    ['ICMP', 'icmp_burst'],
    ...(byType.has('icmp_rtt')
      ? [['ICMP single probe', 'icmp_rtt'] as [string, string]]
      : []),
    ['UDP', 'udp_echo'],
    ['TCP', 'tcp_connect'],
    ['Traceroute', 'traceroute'],
    ...(byType.has('download')
      ? [['Historical controlled download', 'download'] as [string, string]]
      : []),
    ...(byType.has('upload')
      ? [['Historical controlled upload', 'upload'] as [string, string]]
      : []),
    ...(byType.has('cdn_fetch')
      ? [['CDN object fetch', 'cdn_fetch'] as [string, string]]
      : []),
    ...(byType.has('dns_resolver')
      ? [['DNS resolver discovery', 'dns_resolver'] as [string, string]]
      : []),
    ['M-Lab download', 'ndt7_download'],
    ['M-Lab upload', 'ndt7_upload'],
  ];
  for (const m of summary.protocols.filter(
    m => m.targetRole === 'fixed_control',
  ))
    rows.push([
      `${m.type === 'tcp_connect' ? 'TCP' : 'ICMP'} fixed-IP control`,
      `${m.type}:fixed_control`,
    ]);
  if (summary.targetResults?.length) {
    for (let i = rows.length - 1; i >= 0; i--)
      if (
        ['icmp_burst', 'icmp_rtt', 'tcp_connect'].includes(
          rows[i][1].split(':')[0],
        )
      )
        rows.splice(i, 1);
    for (const m of summary.targetResults) {
      const key = JSON.stringify([
        m.type,
        m.targetRole,
        m.targetHost,
        m.targetPort,
      ]);
      byType.set(key, m);
      rows.unshift([
        `${
          m.type === 'tcp_connect' ? 'TCP connect' : 'ICMP'
        } — ${targetDescription(m)}`,
        key,
      ]);
    }
  }
  const known = new Set([
    ...rows.map(([, type]) => type),
    ...(summary.targetResults ?? []).map(m => m.type),
  ]);
  rows.push(
    ...summary.protocols
      .filter(m => m.targetRole !== 'fixed_control' && !known.has(m.type))
      .map(m => [m.type.replaceAll('_', ' '), m.type] as [string, string]),
  );
  return (
    <section
      aria-label="Trip measurement summary"
      className="space-y-3 border-t border-slate-200 pt-4"
    >
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Elapsed trip time', elapsed(startedAt, endedAt)],
          ['Received segments', count(summary.receivedSegments)],
          ['Measurements', count(summary.measurements)],
          ['Failed measurements', count(summary.failures)],
          ['Interrupted measurements', count(summary.interruptions ?? 0)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-slate-50 p-3">
            <dt className="text-xs muted">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-slate-900">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-sm">
        {count(summary.receivedRecords)}/{count(summary.expectedRecords)}{' '}
        expected records received across registered segments.
      </p>
      <div
        className="overflow-x-auto rounded-xl border border-slate-200"
        role="region"
        aria-label="Trip measurement results"
        tabIndex={0}
      >
        <table className="w-full min-w-[540px] text-left text-sm">
          <caption className="sr-only">
            Measurements across received trip segments
          </caption>
          <thead className="bg-slate-50">
            <tr>
              <th scope="col" className="p-3">
                Measurement
              </th>
              <th scope="col" className="p-3">
                Results
              </th>
              <th scope="col" className="p-3">
                Median timing
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, type]) => {
              const m = byType.get(type);
              return (
                <tr key={type} className="border-t border-slate-100 align-top">
                  <th scope="row" className="p-3 font-medium">
                    {label}
                  </th>
                  <td className="p-3">{results(m)}</td>
                  <td className="p-3 whitespace-nowrap">
                    {m?.medianMs != null
                      ? `${m.medianMs.toLocaleString(undefined, {
                          maximumFractionDigits: 1,
                        })} ms ${m?.type === 'tcp_connect' ? 'connect' : 'RTT'}`
                      : 'Unavailable'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <PaperResults summary={summary} />
      <p className="muted text-xs">
        Elapsed time includes gaps and upload pauses. Totals cover received
        evidence only; a complete upload does not mean continuous collection.
      </p>
      <details className="text-xs muted">
        <summary>How to read these results</summary>
        <p className="mt-2">
          Each measurement is counted once, regardless of its number of samples.
          Timing medians pool valid individual probe values, including zero.
          Incomplete bursts cannot establish whole-trip packet loss. A burst can
          succeed despite individual timeouts. TCP timing measures connection
          duration. Traceroute destinations use the library’s qualified labels.
          Capped M-Lab tests are partial results, without a completed speed
          estimate. Different targets make cross-protocol latency comparisons
          unsuitable for isolating protocol overhead.
        </p>
      </details>
    </section>
  );
}

export function PaperResults({ summary }: { summary: TripSummary }) {
  return (
    <>
      {!!summary.paperTargets?.length && (
        <details className="panel p-4 text-sm" open>
          <summary className="font-semibold">
            Target comparisons and CDN phases
          </summary>
          <p className="muted my-2">
            Successful, timing-valid parent medians only. Header arrival is
            cumulative; do not add it to DNS/TCP/TLS. CDN completion is not
            capacity. Edge codes do not verify a city.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[850px] text-left text-xs">
              <thead>
                <tr>
                  {[
                    'Target / CDN',
                    'Completed / attempts',
                    'DNS ms',
                    'TCP ms',
                    'TLS ms',
                    'Headers after ms',
                    'Body ms',
                    'Total ms',
                  ].map(t => (
                    <th className="p-2" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {summary.paperTargets.map(t => (
                  <tr key={`${t.type}:${t.targetId}`} className="border-t">
                    <th className="p-2" title={t.target}>
                      {t.provider ?? t.target ?? t.targetId}
                    </th>
                    <td className="p-2">
                      {t.successful}/{t.attempts}
                      {t.type === 'traceroute'
                        ? `; ${t.reached} library-reached`
                        : ''}
                    </td>
                    {[
                      'dnsLookupMs',
                      'tcpConnectMs',
                      'tlsHandshakeMs',
                      'responseHeadersAfterMs',
                      'bodyReadMs',
                      'totalMs',
                    ].map(k => (
                      <td className="p-2" key={k}>
                        {t.medianPhasesMs[k]?.toLocaleString(undefined, {
                          maximumFractionDigits: 1,
                        }) ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {!!summary.resolvers?.length && (
        <details className="panel p-4 text-sm">
          <summary>
            DNS resolver history ({summary.resolvers.length} received
            observations)
          </summary>
          <p className="muted my-2">
            Configured DNS can be a local forwarder. The observed recursive
            resolver is only shown when NextDNS reports a literal IP;
            unconfigured is a normal response. This is not a DNS latency test.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  <th>Observed UTC</th>
                  <th>Configured DNS</th>
                  <th>Observed resolver</th>
                  <th>Status / reason</th>
                </tr>
              </thead>
              <tbody>
                {summary.resolvers.map((r, i) => (
                  <tr key={r.measurementId ?? i} className="border-t">
                    <td className="p-2">{r.timestamp}</td>
                    <td>{r.configuredDnsServers?.join(', ') ?? '—'}</td>
                    <td>{r.observedResolverIp ?? '—'}</td>
                    <td>
                      {r.resolverStatus ??
                        r.resolverUnavailableReason ??
                        'Unavailable'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  );
}
