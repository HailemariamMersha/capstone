import {
  SUITE,
  configHash,
  type SuiteConfig,
  type MlabProfile,
} from '../config/suiteConfig.ts';

export interface RoundWindow {
  id: string;
  startAt: number;
  endAt: number;
  launchAt: number;
  admitted: boolean | null;
  reason?: string;
  finished?: boolean;
  startedAt?: number;
  releasedAt?: number;
  mlabFinishedAt?: number;
  invoked?: boolean;
  deferredUntil?: number;
  excluded: Record<string, number>;
}
export interface RoundPlan {
  version: 1;
  roundId: string;
  roundIndex: number;
  startedAt: number;
  endsAt: number;
  configHash: string;
  profile: MlabProfile;
  window: RoundWindow | null;
}
export function planRound(
  anchorAt: number,
  roundIndex: number,
  suite: SuiteConfig = SUITE,
  random = 0,
): RoundPlan {
  const start = anchorAt + roundIndex * suite.round.intervalMs;
  const profile = suite.mlab.profile as MlabProfile;
  const window = suite.mlab.window;
  const cadence = suite.mlab.profiles[profile];
  const initial = cadence.initialSpacingRounds ?? cadence.everyRounds;
  return {
    version: 1,
    roundId: `${anchorAt}:${roundIndex}`,
    roundIndex,
    startedAt: start,
    endsAt: start + suite.round.intervalMs,
    configHash: configHash(suite),
    profile,
    window:
      roundIndex === 0 ||
      (roundIndex >= initial &&
        (roundIndex - initial) % cadence.everyRounds === 0)
        ? {
            id: `${anchorAt}:${roundIndex}:mlab`,
            startAt: start + window.startOffsetMs,
            endAt: start + window.endOffsetMs,
            launchAt:
              start +
              window.startOffsetMs +
              Math.floor(
                Math.max(0, Math.min(1, random)) * window.launchJitterMs,
              ),
            admitted: null,
            excluded: {},
          }
        : null,
  };
}

/** A reserved window may wait for cooldown, but must retain the full watchdog/cleanup. */
export function windowAdmission(
  plan: RoundPlan,
  quota: {
    allowed: boolean;
    reason: string;
    ledger?: { nextEligibleAt: number | null } | null;
    nextEligibleAt?: number | null;
  },
  now: number,
  suite: SuiteConfig = SUITE,
) {
  const w = plan.window;
  if (!w) return { allowed: false, reason: 'no_window' };
  const next = quota.ledger?.nextEligibleAt ?? quota.nextEligibleAt;
  const deferred =
    !quota.allowed &&
    quota.reason === 'QUOTA_SPACING' &&
    Number.isSafeInteger(next) &&
    Number(next) >= now;
  if (!quota.allowed && !deferred)
    return { allowed: false, reason: quota.reason };
  const launch = Math.max(now, w.launchAt, deferred ? Number(next) : 0);
  if (
    launch + suite.mlab.window.watchdogMs + suite.mlab.window.cleanupGuardMs >
    w.endAt
  )
    return {
      allowed: false,
      reason: deferred ? quota.reason : 'window_expired',
    };
  if (deferred) {
    w.launchAt = launch;
    w.deferredUntil = Number(next);
  }
  return {
    allowed: true,
    reason: deferred ? 'eligible_after_spacing' : quota.reason,
  };
}
/** Whole ordinary attempt bounds, including failed replies. No shortened probes. */
export function lightBound(type: string, suite: SuiteConfig = SUITE) {
  return (
    suite.light.deadlineMs[type as keyof typeof suite.light.deadlineMs] ?? 10000
  );
}
export function omittedByWindow(
  plan: RoundPlan,
  type: string,
  scheduledAt: number,
  suite: SuiteConfig = SUITE,
) {
  const w = plan.window;
  if (!w?.admitted) return false;
  return (
    scheduledAt < w.endAt &&
    scheduledAt + lightBound(type, suite) + suite.upload.guardMs > w.startAt
  );
}
export function admitRoundWindow(
  plan: RoundPlan,
  admitted: boolean,
  reason: string,
  suite: SuiteConfig = SUITE,
) {
  const w = plan.window;
  if (!w || w.admitted != null) return;
  w.admitted = admitted;
  w.reason = reason;
  if (!admitted) return;
  for (const [type, offset] of Object.entries(suite.light.offsetsMs)) {
    let n = 0;
    for (
      let at = plan.startedAt + offset;
      at < plan.endsAt;
      at += suite.light.intervalMs
    )
      if (omittedByWindow(plan, type, at, suite)) n++;
    w.excluded[type] = n;
  }
}
export function windowBlocks(plan: RoundPlan | undefined, now: number) {
  return (
    !!plan?.window?.admitted &&
    now >= plan.window.startAt &&
    now < plan.window.endAt
  );
}
export function nextWindowDeadline(plan: RoundPlan | undefined, now: number) {
  const w = plan?.window;
  return w?.admitted && now < w.startAt ? w.startAt : Infinity;
}
/** Planned exclusions never enter expected-attempt or lateness denominators. */
export function takeRoundDue(
  type: string,
  due: number,
  now: number,
  plan: RoundPlan | undefined,
  suite: SuiteConfig = SUITE,
) {
  let next = due,
    scheduledAt: number | null = null,
    eligible = 0,
    excluded = 0;
  for (
    ;
    next <= now + suite.collector.toleranceMs;
    next += suite.light.intervalMs
  ) {
    if (plan && omittedByWindow(plan, type, next, suite)) excluded++;
    else {
      eligible++;
      scheduledAt = next;
    }
  }
  if (scheduledAt != null && now - scheduledAt > suite.round.maxLatenessMs)
    return { scheduledAt: null, next, skipped: eligible, excluded };
  return { scheduledAt, next, skipped: Math.max(0, eligible - 1), excluded };
}
