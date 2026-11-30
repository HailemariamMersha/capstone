import {
  SUITE,
  validateSuite,
  loadSuite,
  configHash,
} from '../src/config/suiteConfig';
import {
  planRound,
  admitRoundWindow,
  windowAdmission,
  omittedByWindow,
  takeRoundDue,
} from '../src/trips/roundPlan';
import { paperJobs } from '../src/measurements/paperSuite';
import { parseCache } from '../src/measurements/cache';

test('canonical hashes preserve array order, ignore object key order, and reject unsafe settings', () => {
  expect(configHash({ b: 2, a: 1 })).toBe(configHash({ a: 1, b: 2 }));
  expect(configHash([1, 2])).not.toBe(configHash([2, 1]));
  const bad = JSON.parse(JSON.stringify(SUITE));
  bad.cdn.timeoutMs = 900001;
  expect(() => validateSuite(bad)).toThrow();
  const rejected = jest.fn();
  expect(loadSuite(bad, rejected)).toEqual(SUITE);
  expect(rejected).toHaveBeenCalled();
  bad.cdn.timeoutMs = SUITE.cdn.timeoutMs;
  bad.mlab.profile = 'hourly';
  bad.consentVersion = 'consent-without-hour-profile';
  expect(() => validateSuite(bad)).toThrow(/hourly consent/);
});
test('schedule uses the configured targets and alternates CDN/trace offsets', () => {
  const jobs = paperJobs(0, 0);
  expect(
    jobs.filter(j => j.type === 'cdn_fetch').map(j => j.scheduledAt),
  ).toEqual([2, 4, 6, 8, 10].map(n => n * 60000));
  expect(jobs.filter(j => j.targetId === SUITE.light.control.id)).toHaveLength(
    2,
  );
  const heavy = jobs
    .filter(j => ['cdn_fetch', 'traceroute', 'dns_resolver'].includes(j.type))
    .sort((a, b) => a.scheduledAt - b.scheduledAt);
  expect(new Set(heavy.map(j => j.scheduledAt)).size).toBe(heavy.length);
  const typical = { cdn_fetch: 5000, traceroute: 5000, dns_resolver: 5000 };
  for (let i = 0; i < heavy.length - 1; i++)
    expect(
      heavy[i].scheduledAt + typical[heavy[i].type as keyof typeof typical],
    ).toBeLessThan(heavy[i + 1].scheduledAt);
});
test.each([1, 14, 24])(
  '%i-hour plan has hourly opportunities and counts whole bursts',
  hours => {
    const plans = Array.from({ length: hours * 4 }, (_, i) => planRound(0, i));
    expect(plans.filter(p => p.window)).toHaveLength(hours + 1);
    const p = plans[0];
    expect(p.window?.admitted).toBeNull();
    admitRoundWindow(p, true, 'eligible');
    expect(p.window?.excluded).toEqual({
      icmp_burst: 2,
      udp_echo: 1,
      tcp_connect: 2,
    });
    expect(omittedByWindow(p, 'icmp_burst', 14 * 60000 + 1000)).toBe(false);
    const refused = planRound(0, 0);
    admitRoundWindow(refused, false, 'QUOTA_COUNT');
    expect(omittedByWindow(refused, 'icmp_burst', 13 * 60000 + 1000)).toBe(
      false,
    );
  },
);
test('first two opportunities are thirty minutes apart, then hourly; legacy snapshots retain their cadence', () => {
  const indices = Array.from({ length: 16 }, (_, i) => i).filter(
    i => planRound(0, i).window,
  );
  expect(indices).toEqual([0, 2, 6, 10, 14]);
  const legacy: any = JSON.parse(JSON.stringify(SUITE));
  delete legacy.mlab.profiles.hourly.initialSpacingRounds;
  delete legacy.mlab.profiles.hourly.initialMinSpacingMs;
  expect(
    [0, 1, 2, 3, 4, 5, 6, 7, 8].filter(i => planRound(0, i, legacy).window),
  ).toEqual([0, 4, 8]);
});
test('cooldown may defer launch within a window without shortening watchdog/cleanup or allowing early dispatch', () => {
  const plan = planRound(0, 2),
    w = plan.window!;
  const next = w.startAt + 15000;
  expect(
    windowAdmission(
      plan,
      {
        allowed: false,
        reason: 'QUOTA_SPACING',
        ledger: { nextEligibleAt: next },
      },
      w.startAt - 45000,
    ),
  ).toEqual({ allowed: true, reason: 'eligible_after_spacing' });
  expect(w.launchAt).toBe(next);
  expect(w.deferredUntil).toBe(next);
  const late = planRound(0, 2);
  expect(
    windowAdmission(
      late,
      {
        allowed: false,
        reason: 'QUOTA_SPACING',
        nextEligibleAt: w.endAt - 69000,
      },
      w.startAt - 45000,
    ).allowed,
  ).toBe(false);
  expect(
    windowAdmission(
      planRound(0, 2),
      { allowed: false, reason: 'QUOTA_COUNT', nextEligibleAt: next },
      w.startAt - 45000,
    ).allowed,
  ).toBe(false);
});
test('cache observations preserve mixed layers and null/zero age', () => {
  expect(
    parseCache({
      'x-cache': 'HIT, MISS',
      age: '0',
      'x-served-by': 'cache-x-IAD',
    }),
  ).toMatchObject({
    status: 'UNKNOWN',
    layers: ['HIT', 'MISS'],
    ageSeconds: 0,
    edgeCodes: ['IAD'],
  });
  expect(parseCache({}).ageSeconds).toBeNull();
  expect(parseCache({ 'cf-cache-status': 'HIT' }).status).toBe('HIT');
});

test('delayed wake-ups skip overdue grid slots without treating planned exclusions as missing probes', () => {
  const p = planRound(0, 0);
  admitRoundWindow(p, true, 'eligible');
  const due = takeRoundDue('icmp_burst', 721000, 842000, p);
  expect(due).toEqual({
    scheduledAt: 841000,
    next: 901000,
    skipped: 0,
    excluded: 2,
  });
  const missed = takeRoundDue('tcp_connect', 20000, 180000, p);
  expect(missed.next).toBe(200000);
  expect(missed.skipped).toBe(2);
  const bad = JSON.parse(JSON.stringify(SUITE));
  delete bad.light.deadlineMs.udp_echo;
  expect(() => validateSuite(bad)).toThrow();
});
