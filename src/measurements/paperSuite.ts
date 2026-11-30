import { SUITE } from '../config/suiteConfig.ts';
/** One validated configuration feeds phone, Android assets and reference harness. */
export const PAPER_SUITE_VERSION = SUITE.suiteVersion;
export const PAPER_POLICY_VERSION = SUITE.policyVersion;
export const PAPER_CONSENT_VERSION = SUITE.consentVersion;
export const PAPER_INTERVAL_MS = SUITE.round.intervalMs;
export const PAPER_MAX_LATENESS_MS = SUITE.round.maxLatenessMs;
export const PAPER_CDN_LIMIT = SUITE.cdn.limitBytes;
export const PAPER_DNS_LIMIT = SUITE.resolver.limitBytes;
export const PAPER_CDN_TIMEOUT_MS = SUITE.cdn.timeoutMs;
export const PAPER_DNS_TIMEOUT_MS = SUITE.resolver.timeoutMs;
export const PAPER_BODY_SHA256 = SUITE.cdn.content.sha256;
export const PAPER_REGISTRY = {
  version: PAPER_SUITE_VERSION,
  traces: SUITE.traceroute.targets.map(t => ({
    ...t,
    mode: t.mode as 'literal' | 'hostname',
    protocol: t.protocol as 'icmp' | 'udp',
  })),
  cdns: SUITE.cdn.targets,
  content: SUITE.cdn.content,
  resolverDomain: SUITE.resolver.domain,
};
export type PaperJobType =
  | 'traceroute'
  | 'cdn_fetch'
  | 'dns_resolver'
  | 'icmp_burst'
  | 'tcp_connect';
export interface PaperJob {
  key: string;
  type: PaperJobType;
  targetId: string;
  roundId: string;
  scheduledAt: number;
  timeoutMs: number;
}
export interface PaperSchedule {
  version: typeof PAPER_SUITE_VERSION;
  anchorAt: number;
  roundIndex: number;
  completed: string[];
  lastHeavyEnd?: number;
}
export function paperJobs(anchorAt: number, round: number): PaperJob[] {
  const base = anchorAt + round * PAPER_INTERVAL_MS;
  const roundId = `${anchorAt}:${round}`;
  const job = (
    type: PaperJobType,
    targetId: string,
    offset: number,
    timeoutMs: number,
  ): PaperJob => ({
    key: `${type}:${targetId}`,
    type,
    targetId,
    roundId,
    scheduledAt: base + offset,
    timeoutMs,
  });
  const rotate = <T>(items: readonly T[]) =>
    items.map((_, i) => items[(i + round) % items.length]);
  return [
    job(
      'dns_resolver',
      'nextdns',
      SUITE.resolver.offsetMs,
      PAPER_DNS_TIMEOUT_MS,
    ),
    ...rotate(PAPER_REGISTRY.traces).map((t, i) =>
      job(
        'traceroute',
        t.id,
        SUITE.traceroute.firstOffsetMs + i * SUITE.traceroute.spacingMs,
        SUITE.traceroute.deadlineMs,
      ),
    ),
    ...rotate(PAPER_REGISTRY.cdns).map((t, i) =>
      job(
        'cdn_fetch',
        t.id,
        SUITE.cdn.firstOffsetMs + i * SUITE.cdn.spacingMs,
        PAPER_CDN_TIMEOUT_MS,
      ),
    ),
    job(
      'icmp_burst',
      SUITE.light.control.id,
      SUITE.light.control.offsetMs,
      SUITE.light.deadlineMs.icmp_burst,
    ),
    job(
      'tcp_connect',
      SUITE.light.control.id,
      SUITE.light.control.offsetMs,
      SUITE.light.deadlineMs.tcp_connect,
    ),
  ];
}
export function newPaperSchedule(anchorAt: number): PaperSchedule {
  return {
    version: PAPER_SUITE_VERSION,
    anchorAt,
    roundIndex: 0,
    completed: [],
  };
}
/** Advance/expire without replaying old rounds; skipped counts stay bounded. */
export function readyPaperJobs(state: PaperSchedule, now: number) {
  const skipped = new Map<string, { job: PaperJob; count: number }>();
  const skip = (job: PaperJob, count = 1) => {
    const old = skipped.get(job.key);
    skipped.set(job.key, { job, count: (old?.count ?? 0) + count });
  };
  const round = Math.max(
    state.roundIndex,
    Math.floor((now - state.anchorAt) / PAPER_INTERVAL_MS),
  );
  if (round > state.roundIndex) {
    for (const job of paperJobs(state.anchorAt, state.roundIndex)) {
      if (!state.completed.includes(job.key)) skip(job);
      if (round - state.roundIndex > 1) skip(job, round - state.roundIndex - 1);
    }
    state.roundIndex = round;
    state.completed = [];
  }
  const ready: PaperJob[] = [];
  for (const job of paperJobs(state.anchorAt, state.roundIndex)) {
    if (state.completed.includes(job.key)) continue;
    if (now > job.scheduledAt + PAPER_MAX_LATENESS_MS) {
      state.completed.push(job.key);
      skip(job);
    } else if (job.scheduledAt <= now + SUITE.collector.toleranceMs)
      ready.push(job);
  }
  return {
    ready: ready.sort((a, b) => a.scheduledAt - b.scheduledAt),
    skipped: [...skipped.values()],
  };
}
