import { PILOT_TRIP_POLICY, PAPER_TRIP_POLICY } from '../../src/trips/model.ts';
import { COLLECTOR_POLICY } from '../../src/trips/scheduler.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pairedTimes, QUALIFICATION_MS, runSchedule } from './schedule.mjs';
import * as tools from './tools.mjs';
import { clockTime, createOutput, createRunner, duration, envValues, isTunnel, pairingSettings, parseRoute, preflightTargets, tcpTarget } from './run.mjs';
import { protocolSummary, targetSummaries, wilson } from './summary.mjs';
import { SUITE } from '../../src/config/suiteConfig.ts';
import { compare, endpointOf, loadSessions, markdown, readInputs, saveComparison } from './compare.mjs';
import { fingerprint, verifyEvidence } from './evidence.mjs';

const fixture = name =>
  readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', name), 'utf8');
const T0 = Date.parse('2026-11-21T00:00:00Z');

/** Time advances only when every task is waiting. */
function virtualClock() {
  let t = T0;
  let timers = [];
  let suspended = 0;
  const clock = {
    now: () => t,
    mono: () => t - T0 - suspended,
    suspend(ms) {
      t += ms;
      suspended += ms;
    },
    wait: (ms, signal) =>
      new Promise(resolve => {
        if (signal?.aborted) return resolve();
        const timer = { at: t + Math.max(0, ms), resolve };
        timers.push(timer);
        signal?.addEventListener('abort', () => {
          timers = timers.filter(x => x !== timer);
          resolve();
        });
      }),
    async drive(promise) {
      let done = false;
      const settled = promise.finally(() => (done = true));
      settled.catch(() => {});
      while (!done) {
        for (let i = 0; i < 3 && !done; i++) await new Promise(r => setImmediate(r));
        if (done) break;
        assert.ok(timers.length, 'schedule stalled with no timers');
        const next = timers.reduce((a, b) => (b.at < a.at ? b : a));
        timers = timers.filter(x => x !== next);
        t = Math.max(t, next.at);
        next.resolve();
      }
      return settled;
    },
  };
  return clock;
}
// Typical durations from saved phone exports.
const TYPICAL = {
  icmp_burst: 3542, udp_echo: 7839, tcp_connect: 41, traceroute: 3457,
  cdn_fetch: 800, dns_resolver:200, download: 41633, upload: 4478, ndt7_download: 21000, control_gateway: 2600, control_icmp: 5400, control_tcp: 600,
};
async function simulate(options, hooks = {}) {
  const clock = virtualClock();
  const log = {
    saved: [],
    controls: [],
    events: [],
    segments: 0,
    closed: 0,
    overlap: false,
  };
  let active = 0;
  const trip = await clock.drive(
    runSchedule(
      {
        clock,
        run: async (type, { signal, paperJob }) => {
          if (active++) log.overlap = true;
          const before = clock.now();
          await clock.wait(
            hooks.duration?.(type, before - T0, paperJob) ?? TYPICAL[type],
            signal,
          );
          await hooks.after?.(type, clock);
          active--;
          const base = {
            type,
            value: 1,
            unit: 'ms',
            success: !signal.aborted,
            errorType: signal.aborted ? 'cancelled' : null,
            durationMs: clock.now() - before,
          };
          const result = { ...base, ...hooks.result?.(type, base) };
          return type === 'ndt7_download'
            ? [result, { ...result, type: 'ndt7_upload' }]
            : result;
        },
        identity: async () => true,
        sink: {
          openSegment: async () => void log.segments++,
          closeSegment: async () => void log.closed++,
          event: async (kind, details) =>
            void log.events.push({ kind, details, at: clock.now() - T0 }),
          save: async (m, control) =>
            void (control ? log.controls : log.saved).push(m),
        },
      },
      { policy: PILOT_TRIP_POLICY, random: () => 0.5, ...options },
    ),
  );
  return { ...log, trip };
}
const count = (rows, type) => rows.filter(m => m.type === type).length;
const start = m => Date.parse(m.scheduling.startedAt) - T0;

test('a simulated overnight trip matches the recorded phone trip', async () => {
  // Phone: 11 h 17 min 56 s; 675 ICMP, UDP and TCP; 46 traceroutes; 46 segments.
  const r = await simulate(
    { durationMs: (11 * 3600 + 17 * 60 + 56) * 1000, controls: true, mlab: true,
      policy: { ...PILOT_TRIP_POLICY, version:'flight-pilot-hourly-2026-11-20', downloadBytes:5000000, downloadTimeoutMs:undefined },
      collectorPolicy:{ ...COLLECTOR_POLICY, version:'collector-scheduler-2026-11-08', boundaryGraceMs:0 } },
    // Both of that trip's downloads timed out, at 90 s each.
    {
      duration: type => (type === 'download' ? 90000 : undefined),
      result: type => (type === 'download' ? { success: false, errorType: 'timeout' } : {}),
    },
  );
  for (const type of ['icmp_burst', 'udp_echo', 'tcp_connect']) assert.equal(count(r.saved, type), 675, type);
  assert.equal(count(r.saved, 'traceroute'), 46);
  assert.equal(r.segments, 46);
  assert.equal(r.closed, 46);
  assert.equal(r.overlap, false);
  assert.equal(count(r.saved, 'download'), 2);
  assert.ok(r.events.some(e => e.kind === 'transfer_disabled' && e.details.type === 'download'));
});

test('first hour follows the app order and timing', async () => {
  const r = await simulate({ durationMs: 3600000, controls: false, mlab: true });
  const first = type => start(r.saved.find(m => m.type === type)) - QUALIFICATION_MS;
  // Probes may begin up to the app's one-second tolerance early.
  for (const [type, at] of [['icmp_burst', 1000], ['udp_echo', 10000], ['tcp_connect', 20000], ['traceroute', 60000]])
    assert.ok(first(type) >= at - 1000 && first(type) <= at + 5000, `${type} ${first(type)}`);
  assert.ok(first('ndt7_download') >= 60000 && first('ndt7_download') <= 181000 + 12000);
  assert.ok(first('download') >= 299000 && first('download') <= 330000, String(first('download')));
  assert.ok(first('upload') > first('download'));
  assert.equal(count(r.saved, 'download'), 1);
});

for (const hours of [14, 24]) test(`${hours}-hour new-policy scheduling preserves boundaries and ten transfer slots`, async () => {
  const r = await simulate({ durationMs: hours * 3600000, controls: false, mlab: true, uploadPauseMs: 22000 });
  assert.equal(r.overlap, false);
  // A final short segment may retain control events at Stop; it must not
  // create an additional measurement window or discard those events.
  assert.ok(r.segments >= hours * 4 && r.segments <= hours * 4 + 1);
  assert.equal(r.closed, r.segments);
  assert.equal(count(r.saved, 'ndt7_download'), 1);
  assert.equal(count(r.saved, 'ndt7_upload'), 1);
  assert.equal(count(r.saved, 'download'), 10);
  assert.equal(count(r.saved, 'upload'), 10);
  assert.equal(r.trip.policy.downloadBytes, 500000);
  const pauses = r.events.filter(e => e.kind === 'upload_pause');
  for (let i = 0; i < pauses.length; i++) {
    const started = Date.parse(pauses[i].details.startedAt) - T0;
    assert.ok(started >= (i + 1) * 900000 && started <= (i + 1) * 900000 + 10000, String(started));
  }
});

test('upload gaps stop probing for the configured time every fifteen minutes', async () => {
  const r = await simulate({ durationMs: 3600000, controls: true, uploadPauseMs: 22000 });
  const gaps = r.events.filter(e => e.kind === 'upload_pause').map(e => e.details);
  assert.equal(gaps.filter(g => g.durationMs > 0).length, 3);
  for (const gap of gaps) {
    assert.equal(gap.simulated, true);
    assert.ok(gap.durationMs === 22000 || gap.durationMs === 0);
    const [a, b] = [Date.parse(gap.startedAt), Date.parse(gap.endedAt)];
    for (const m of [...r.saved, ...r.controls])
      assert.ok(Date.parse(m.scheduling.callbackAt) <= a || Date.parse(m.scheduling.startedAt) >= b);
  }
});

test('work exceeding boundary grace is interrupted and kept', async () => {
  // Qualifying at 44 s puts a slow ICMP burst across the 900 s boundary.
  const r = await simulate(
    { durationMs: 1100000, paired: { qualifiedAt: T0 + 44000, transferAt: T0 + 3600000 } },
    { duration: (type, at) => (type === 'icmp_burst' && at > 880000 && at < 890000 ? 34000 : undefined) },
  );
  const cancelled = r.saved.filter(m => m.errorType === 'interrupted' && m.interruptionReason === 'segment_boundary');
  assert.equal(cancelled.length, 1);
  assert.equal(Date.parse(cancelled[0].scheduling.callbackAt) - T0, 910000);
  assert.equal(r.events.filter(e => e.kind === 'upload_pause').length, 1);
  assert.equal(r.overlap, false);
});

test('late slots are skipped, not replayed', async () => {
  const r = await simulate({ durationMs: 900000, policy: { ...PILOT_TRIP_POLICY, downloadBytes: 5000000, downloadTimeoutMs: 90000 } }, { duration: type => (type === 'download' ? 88000 : undefined) });
  assert.ok(r.events.some(e => e.kind === 'probe_skipped' && e.details.reason === 'busy_deadline'));
  const times = r.saved.filter(m => m.type === 'icmp_burst').map(start);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] > 20000);
});

test('control probes never delay an app probe', async () => {
  const withControls = await simulate({ durationMs: 3 * 3600000, controls: true, mlab: true }, { duration: type => ({ control_gateway: 24900, control_icmp: 24900, control_tcp: 10900 })[type] });
  const without = await simulate({ durationMs: 3 * 3600000, controls: false, mlab: true });
  // At worst-case durations the lab probe gives up its slot; normally all run nearly every minute.
  assert.ok(count(withControls.controls, 'control_gateway') > 140, String(count(withControls.controls, 'control_gateway')));
  const typical = await simulate({ durationMs: 3 * 3600000, controls: true });
  for (const type of ['control_gateway', 'control_icmp', 'control_tcp'])
    assert.ok(count(typical.controls, type) > 160, `${type} ${count(typical.controls, type)}`);
  const starts = r => r.saved.map(m => [m.type, m.scheduledAt, Math.round(start(m) / 1500)]);
  assert.deepEqual(starts(withControls).map(x => x.slice(0, 2)), starts(without).map(x => x.slice(0, 2)));
  const late = r => Math.max(...r.saved.map(m => m.scheduling.latenessMs));
  assert.ok(late(withControls) - late(without) <= 1500, `${late(withControls)} vs ${late(without)}`);
});

test('a sleeping computer is recorded as a gap and its timing is rejected', async () => {
  let slept = false;
  const r = await simulate({ durationMs: 1500000 }, {
    after: (type, clock) => {
      if (type === 'icmp_burst' && !slept && clock.now() - T0 > 300000) {
        slept = true;
        clock.suspend(400000);
      }
    },
  });
  const bad = r.saved.filter(m => !m.scheduling.timingValid);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].success, false);
  assert.equal(bad[0].errorType, 'interrupted');
  assert.ok(r.events.some(e => e.kind === 'collector_gap'));
});

test('paired light offsets and historical transfer offsets remain deterministic', () => {
  for (const lag of [0, 5000, 45000, 200000, 400000, 3500000, 7000000]) {
    const p = pairedTimes(T0, T0 + lag);
    assert.ok(p.qualifiedAt >= T0 + lag);
    assert.equal((p.qualifiedAt - T0) % 60000, 30000);
    const phase = (p.transferAt - T0 - 300000) % 3600000;
    assert.ok(phase >= 150000 && phase <= 3450000, `lag ${lag} phase ${phase}`);
  }
  const prompt = pairedTimes(T0, T0 + 5000);
  assert.equal(prompt.mlabDueAt, T0 + 225000);
  assert.equal(prompt.transferAt, T0 + 450000);
});

test('full paired CLI scope is the default, retains explicit M-Lab consent and validates flags', () => {
  assert.deepEqual(pairingSettings({ 'phone-qualified-at': 'now' }), {
    paired: true, pairedSuite: 'full',
  });
  assert.deepEqual(pairingSettings({ 'phone-qualified-at': 'now', 'accept-mlab': true }), {
    paired: true, pairedSuite: 'full',
  });
  assert.deepEqual(pairingSettings({ 'phone-started-at': 'now', 'accept-mlab': true }), {
    paired: true, pairedSuite: 'full',
  });
  assert.throws(() => pairingSettings({ 'phone-started-at': 'now', 'phone-qualified-at': 'now' }), /not both/);
  assert.deepEqual(pairingSettings({}), { paired: false, pairedSuite: null });
  assert.deepEqual(pairingSettings({ 'phone-qualified-at': 'now', 'paired-suite': 'light' }), {
    paired: true, pairedSuite: 'light',
  });
  assert.throws(() => pairingSettings({ 'paired-suite': 'full' }), /requires --phone-qualified-at/);
  assert.throws(() => pairingSettings({ 'phone-qualified-at': 'now', 'paired-suite': 'invalid' }), /full or light/);
  assert.throws(() => pairingSettings({ 'phone-qualified-at': 'now', 'paired-suite': 'light', 'accept-mlab': true }), /Light paired/);
  for (const lag of [0, 45000, 200000, 3600000]) {
    const full = pairedTimes(T0, T0 + lag, 'full');
    assert.equal(full.qualifiedAt, T0);
    assert.equal(full.suite, 'full');
    assert.ok(full.mlabDueAt >= T0 + lag + 2000);
  }
});

test('ping output', () => {
  const parse = (name, stderr = '') => tools.parsePing({ stdout: name ? fixture(name) : '', stderr });
  assert.deepEqual(
    [parse('ping-linux-ok.txt').rttMs, parse('ping-linux-ok.txt').ttl, parse('ping-linux-ok.txt').replyBytes, parse('ping-linux-ok.txt').address],
    [23.4, 116, 72, '142.250.200.46'],
  );
  assert.equal(parse('ping-macos-ok.txt').rttMs, 0.446);
  for (const name of ['ping-linux-timeout.txt', 'ping-macos-timeout.txt']) {
    assert.equal(parse(name).errorType, 'timeout');
    assert.ok(parse(name).address);
  }
  assert.equal(parse('ping-linux-unreachable.txt').errorType, 'network');
  assert.equal(parse(null, 'ping: cannot resolve nosuch.invalid: Unknown host').errorType, 'network');
  assert.ok(tools.pingArgs('x', 'linux').includes('-4'));
  assert.equal(tools.pingArgs('x', 'linux')[tools.pingArgs('x', 'linux').indexOf('-W') + 1], '2');
  assert.equal(tools.pingArgs('x', 'darwin')[tools.pingArgs('x', 'darwin').indexOf('-W') + 1], '2000');
  assert.equal(tools.pingArgs('x', 'darwin')[tools.pingArgs('x', 'darwin').indexOf('-i') + 1], '0.1');
});

test('ICMP burst keeps partial loss and cancellation', async () => {
  const replies = ['ping-linux-ok.txt', 'ping-linux-timeout.txt'];
  let n = 0;
  const run = async () => ({ stdout: fixture(replies[n++ % 2]), stderr: '', stoppedBy: null, spawnError: null, durationMs: 1, argv: [] });
  const result = await tools.icmpBurst('google.com', { signal: new AbortController().signal, run, wait: async () => {} });
  assert.equal(result.fields.success, true);
  assert.equal(result.fields.details.nonResponsePercent, 50);
  assert.equal(result.fields.details.summary.successiveDifferenceMs, null);
  const abort = new AbortController();
  n = 0;
  const stopped = await tools.icmpBurst('google.com', {
    signal: abort.signal,
    run: async () => (n === 3 && abort.abort(), run()),
    wait: async () => {},
  });
  assert.equal(stopped.fields.errorType, 'cancelled');
  assert.equal(stopped.fields.details.complete, false);
  assert.equal(stopped.fields.details.nonResponsePercent, null);
  assert.equal(stopped.fields.details.samples.length, 4);
});

test('traceroute output on both platforms', () => {
  const linux = tools.parseTraceroute({ stdout: fixture('trace-linux.txt'), stderr: '' });
  assert.equal(linux.target, '142.250.200.46');
  assert.deepEqual(linux.samples.map(s => s.hop), [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5]);
  assert.deepEqual(linux.samples.filter(s => s.hop === 3).map(s => [s.address, s.kind]), [
    ['10.20.0.1', 'time_exceeded'], ['10.20.0.5', 'time_exceeded'], [null, 'timeout'],
  ]);
  assert.deepEqual(linux.samples.filter(s => s.hop === 4).map(s => s.kind), ['icmp_error', 'icmp_error', 'timeout']);
  assert.ok(linux.samples.filter(s => s.hop === 5).every(s => s.kind === 'port_unreachable'));
  const mac = tools.parseTraceroute({ stdout: fixture('trace-macos.txt'), stderr: fixture('trace-macos.stderr.txt') });
  assert.equal(mac.target, '142.250.200.46');
  assert.deepEqual(mac.samples.map(s => s.hop), [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
  assert.equal(mac.samples[7].address, '10.20.0.5');
});

test('traceroute timeout keeps partial hops', async () => {
  const run = async () => ({ stdout: fixture('trace-linux.txt').split('\n').slice(0, 4).join('\n'), stderr: '', stoppedBy: 'timeout', spawnError: null, durationMs: 45000, argv: [] });
  const { fields } = await tools.traceroute('google.com', { signal: new AbortController().signal, run });
  assert.equal(fields.success, false);
  assert.equal(fields.errorType, 'timeout');
  assert.equal(fields.route.samples.length, 9);
  assert.equal(fields.route.complete, false);
});

const curlJson = overrides => JSON.stringify({
  exitcode: 0, http_code: 200, http_version: '1.1', remote_ip: '203.0.113.5', size_download: 5000000, size_upload: 0, errormsg: null,
  time_namelookup: 0.01, time_connect: 0.05, time_appconnect: 0.1, time_pretransfer: 0.1, time_starttransfer: 0.2, time_total: 4, ...overrides,
});
test('TCP value is lookup plus handshake, and survives a later TLS failure', async () => {
  const run = async () => ({ stdout: curlJson({ exitcode: 35, http_code: 0 }), stderr: '', stoppedBy: null, durationMs: 900, argv: [] });
  const { fields } = await tools.tcpConnect('https://google.com', { signal: new AbortController().signal, timeoutMs: 10000, run });
  assert.equal(fields.success, true);
  assert.equal(fields.value, 50);
  assert.ok(Math.abs(fields.baseline.handshakeMs - 40) < 1e-9);
  const failed = await tools.tcpConnect('https://google.com', {
    signal: new AbortController().signal, timeoutMs: 10000,
    run: async () => ({ stdout: curlJson({ exitcode: 28, remote_ip: '', time_connect: 0 }), stderr: '', stoppedBy: null, durationMs: 10000, argv: [] }),
  });
  assert.equal(failed.fields.errorType, 'timeout');
  assert.equal(failed.fields.value, null);
});

test('transfers reject captive portals and keep partial bytes', async () => {
  const { writeFile } = await import('node:fs/promises');
  const go = (json, headers, stoppedBy = null, body = 'x') =>
    tools.transfer('download', 'https://probe.example', 5000000, 'id', {
      signal: new AbortController().signal, timeoutMs: 90000,
      run: async (_, args) => {
        await writeFile(args[args.indexOf('-D') + 1], headers);
        await writeFile(args[args.indexOf('-o') + 1], body);
        return { stdout: json, stderr: '', stoppedBy, durationMs: 4000, argv: [] };
      },
    });
  const good = 'HTTP/1.1 200 OK\r\nX-Capstone-Probe: 1\r\nX-Probe-Region: lab\r\n\r\n';
  const ok = (await go(curlJson(), good)).fields;
  assert.equal(ok.value, 10);
  assert.equal(ok.probeRegion, 'lab');
  assert.equal((await go(curlJson(), 'HTTP/1.1 200 OK\r\nServer: portal\r\n\r\n')).fields.errorType, 'invalid_response');
  const partial = (await go(curlJson({ exitcode: 28, size_download: 904960, errormsg: 'timed out' }), good)).fields;
  assert.equal(partial.errorType, 'timeout');
  assert.equal(partial.transferredBytes, 904960);
  assert.equal(partial.value, null);
});

test('NDT7 uses client bytes for download and receiver bytes for upload', async () => {
  const run = async () => ({ stdout: fixture('ndt7.jsonl'), stderr: '', stoppedBy: null, spawnError: null, durationMs: 21000, argv: [] });
  const { pair } = await tools.ndt7('v0.10.1', { signal: new AbortController().signal, timeoutMs: 60000, run });
  assert.deepEqual(pair.map(p => p.value), [100, 50]);
  assert.equal(pair[1].reference.serverCounterSource, 'tcp_info');
  const { pair: none } = await tools.ndt7('v', { signal: new AbortController().signal, timeoutMs: 1, run: async () => ({ stdout: '', stderr: '', stoppedBy: 'timeout', spawnError: null, durationMs: 1, argv: [] }) });
  assert.ok(none.every(p => !p.success && p.errorType === 'timeout'));
});

test('a missing tool is reported, not thrown', async () => {
  const r = await tools.exec('no-such-tool-xyz', []);
  assert.equal(r.spawnError, 'ENOENT');
});

test('settings', () => {
  assert.equal(duration('20m'), 1200000);
  assert.throws(() => duration('20'));
  assert.deepEqual(envValues('SECRET=x\nSKYMEASURE_PROBE_URL="https://a"\n', ['SKYMEASURE_PROBE_URL']), { SKYMEASURE_PROBE_URL: 'https://a' });
  assert.ok(['utun6', 'tun0', 'wg0', 'ppp0'].every(isTunnel));
  assert.ok(!['en0', 'wlan0', 'eth0', 'lo0'].some(isTunnel));
  const now = new Date(2026, 10, 23, 0, 2, 0);
  assert.equal(clockTime('23:59:30', now), new Date(2026, 10, 22, 23, 59, 30).getTime());
});

test('loss counts only answered or timed-out probes', () => {
  const m = (samples, extra = {}) => ({ type: 'icmp_burst', success: true, details: { samples, complete: true }, scheduling: { timingValid: true }, ...extra });
  const s = protocolSummary('icmp_burst', [
    m([{ sequence: 0, rttMs: 10, errorType: null }, { sequence: 1, rttMs: null, errorType: 'timeout' }, { sequence: 2, rttMs: null, errorType: 'cancelled' }]),
    m([{ sequence: 0, rttMs: 9999, errorType: null }], { scheduling: { timingValid: false } }),
  ]);
  assert.equal(s.lossPercent, 50);
  assert.equal(s.medianMs, 10);
  assert.equal(s.timingExcluded, 1);
  const [low, high] = wilson(0, 100);
  assert.ok(low === 0 && high > 3 && high < 4);
});

function session(id, offsetMs, rtt, { ip = '198.51.100.7', target = '142.250.200.46', phone = false } = {}) {
  const measurements = Array.from({ length: 30 }, (_, i) => {
    const at = new Date(T0 + offsetMs + i * 60000).toISOString();
    return {
      id: `${id}-${i}`, sessionId: id, type: 'icmp_burst', timestamp: at, success: true, value: rtt + (i % 3), unit: 'ms',
      method: phone ? 'icmp_echo_burst' : 'baseline_ping_burst', scheduling: { startedAt: at, timingValid: true, latenessMs: 0 },
      details: { complete: true, samples: [{ sequence: 0, timestamp: at, rttMs: rtt + (i % 3), errorType: null, ...(phone ? { packet: { resolvedAddress: target } } : { resolvedAddress: target }) }] },
    };
  });
  return { session: { id, config: { collectionMode: phone ? 'flight_auto' : 'linux_baseline' } }, measurements, events: [], snapshots: [{ id: `${id}-s`, publicIp: ip, asn: 5384 }] };
}
test('comparison pairs nearby bursts and reports phone minus baseline', () => {
  const r = compare([session('p', 0, 30, { phone: true })], [session('b', 30000, 25)], []);
  assert.equal(r.paired.icmp_burst.pairs, 30);
  assert.equal(r.paired.icmp_burst.medianDifferenceMs, 5);
  assert.equal(r.comparability.publicIp, 'match');
  assert.equal(r.comparability.asn, 'match');
  assert.equal(r.comparability.googleTargets, 'match');
});
test('comparison flags different networks, targets and missing overlap', () => {
  const r = compare(
    [session('p', 0, 30, { phone: true })],
    [session('b', 86400000, 25, { ip: '203.0.113.9', target: '142.250.1.1' })], [],
  );
  assert.equal(r.comparability.publicIp, 'mismatch');
  assert.equal(r.comparability.googleTargets, 'mismatch');
  assert.equal(r.comparability.overlapMinutes, 0);
  assert.equal(r.paired.icmp_burst.pairs, 0);
  assert.ok(r.flags.length >= 3);
});
test('a baseline file is not accepted as phone evidence', () => {
  assert.throws(() => loadSessions([session('b', 0, 1)], 'phone'));
  assert.throws(() => loadSessions([session('p', 0, 1, { phone: true })], 'baseline'));
});
test('raw baseline evidence is written with private directory and file permissions', async () => {
  const { mkdtemp, mkdir, chmod, stat, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'baseline-private-'));
  const outputDirectory = path.join(directory, 'run');
  try {
    await mkdir(outputDirectory, { mode: 0o755 });
    await chmod(outputDirectory, 0o755);
    const output = await createOutput(outputDirectory, { runId: 'test', config: {}, environment: {} });
    const raw = await output.saveRaw('a'.repeat(32), 'icmp_burst', [{ stdout: 'reference output' }]);
    await output.event('example', {});
    assert.equal((await stat(outputDirectory)).mode & 0o077, 0);
    assert.equal((await stat(path.join(outputDirectory, raw))).mode & 0o077, 0);
    assert.equal((await stat(path.join(outputDirectory, 'journal.jsonl'))).mode & 0o077, 0);
  } finally {
    await rm(directory, { recursive: true });
  }
});
test('a whole run folder loads, including its summary and controls, and renders', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'baseline-test-'));
  try {
    await writeFile(path.join(dir, 'segment-000.json'), JSON.stringify(session('b', 30000, 25)));
    await writeFile(path.join(dir, 'summary.json'), JSON.stringify({ segments: 2 }));
    await writeFile(path.join(dir, 'control.json'), JSON.stringify({ measurements: [] }));
    const loaded = await readInputs([dir]);
    assert.equal(loaded.length, 1);
    const text = markdown(compare([session('p', 0, 30, { phone: true })], loaded, []));
    assert.ok(text.includes('| icmp_burst | 30 |'));
    assert.ok(!text.includes('undefined') && !text.includes('NaN'));
    assert.ok(!text.includes('198.51.100.7'));
    await assert.rejects(readInputs([path.join(dir, 'summary.json')]));
  } finally {
    await rm(dir, { recursive: true });
  }
});
test('router discovery on both platforms, and a silent router is not probed', async () => {
  assert.deepEqual(parseRoute('   route to: 142.250.1.1\n    gateway: 192.168.1.1\n  interface: en0\n'), { interface: 'en0', gateway: '192.168.1.1' });
  assert.deepEqual(parseRoute('142.250.1.1 via 192.168.1.1 dev wlan0 src 192.168.1.5 uid 1000 \n    cache \n'), { interface: 'wlan0', gateway: '192.168.1.1' });
  assert.deepEqual(parseRoute('127.0.0.1 dev lo src 127.0.0.1 uid 1000 \n'), { interface: 'lo', gateway: null });
  assert.equal(parseRoute('    gateway: link#12\n  interface: en0\n').gateway, null);
  const r = await simulate({ durationMs: 1800000, controls: ['control_icmp', 'control_tcp'] });
  assert.equal(count(r.controls, 'control_gateway'), 0);
  assert.ok(count(r.controls, 'control_icmp') > 20);
});

for (const hours of [14,24]) test(`paper suite ${hours}h has no controlled transfers or catch-up duplication`, async () => {
  const r=await simulate({durationMs:hours*3600000,policy:PAPER_TRIP_POLICY});
  assert.equal(r.overlap,false);
  assert.equal(r.saved.some(m=>['download','upload'].includes(m.type)),false);
  assert.ok(r.saved.filter(m=>m.type==='cdn_fetch').length > 100);
  assert.equal(r.trip.transferPairs,0);
});

test('curl phase differences preserve zero and distinguish cumulative header time', () => {
  assert.deepEqual(
    tools.paperCurlPhases({
      phasesMs: { dns: 0, connect: 10, tls: 30, firstByte: 70, total: 90 },
    }),
    {
      dnsLookupMs: 0,
      tcpConnectMs: 10,
      tlsHandshakeMs: 20,
      responseHeadersAfterMs: 70,
      bodyReadMs: 20,
      totalMs: 90,
    },
  );
  assert.equal(tools.paperCurlPhases(null).dnsLookupMs, null);
});
test('terminal DNS discovery uses random host without identifiers and preserves absent resolver', async () => {
  const { writeFile } = await import('node:fs/promises');
  const job = {
    type: 'dns_resolver',
    targetId: 'nextdns',
    roundId: 'private-must-not-be-in-url',
    timeoutMs: 20000,
  };
  let argv;
  const result = await tools.paperHttp(job, {
    run: async (command, args) => {
      argv = args;
      assert.equal(args[0], '-q', 'ignore local curl configuration before all other arguments');
      assert.equal(command, 'curl');
      await writeFile(
        args[args.indexOf('-o') + 1],
        JSON.stringify({
          status: 'ok',
          profile: 'secret',
          clientName: 'secret',
        }),
      );
      await writeFile(
        args[args.indexOf('-D') + 1],
        'HTTP/1.1 200 OK\r\nSet-Cookie: private=secret\r\nX-Cache: HIT\r\n\r\n',
      );
      return {
        code: 0,
        stdout: JSON.stringify({
          http_code: 200,
          time_namelookup: 0,
          time_connect: 0.01,
          time_appconnect: 0.03,
          time_starttransfer: 0.07,
          time_total: 0.09,
        }),
        durationMs: 90,
      };
    },
  });
  assert.match(argv.at(-1), /^https:\/\/[a-f0-9]{32}\.test\.nextdns\.io\/$/);
  assert.equal(argv.includes('--location'), false);
  assert.equal(argv.includes('--retry'), false);
  assert.equal(result.fields.success, true);
  assert.equal(result.fields.value, null);
  assert.equal(result.fields.paper.observedResolverIp, null);
  assert.equal(result.fields.paper.headers['x-cache'], 'HIT');
  assert.equal(JSON.stringify(result.fields).includes('secret'), false);
});
test('terminal CDN rejects changed content and retains partial failure bytes', async () => {
  const { writeFile } = await import('node:fs/promises');
  const result = await tools.paperHttp(
    { type: 'cdn_fetch', targetId: 'google', roundId: '0:0', timeoutMs: 90000 },
    {
      run: async (_command, args) => {
        assert.equal(args.includes('--http1.1'), true);
        assert.equal(args.includes('Accept-Encoding: identity'), true);
        assert.equal(
          args.some(s => s.includes('no-cache')),
          false,
        );
        await writeFile(args[args.indexOf('-o') + 1], 'partial');
        return {
          code: 28,
          stdout: JSON.stringify({ http_code: 200, time_total: 90 }),
          durationMs: 90000,
        };
      },
    },
  );
  assert.equal(result.fields.success, false);
  assert.equal(result.fields.value, null);
  assert.equal(result.fields.paper.bodyBytes, 7);
  assert.equal(result.fields.paper.bodyComplete, false);
});

test('paired paper runs send no heavy tests, traces or resolver discovery', async () => {
  const paired = pairedTimes(T0, T0);
  const r = await simulate({
    durationMs: 3600000,
    policy: PAPER_TRIP_POLICY,
    paired,
    controls: false,
  });
  assert.equal(r.trip.validationMode, 'paired_light_only');
  assert.ok(r.saved.length > 150);
  assert.ok(
    r.saved.every(m =>
      ['icmp_burst', 'tcp_connect', 'udp_echo'].includes(m.type),
    ),
  );
  assert.ok(
    r.events.some(
      e =>
        e.kind === 'validation_scope' &&
        e.details.excluded.includes('cdn_fetch'),
    ),
  );
  await assert.rejects(
    simulate({
      durationMs: 3600000,
      policy: PAPER_TRIP_POLICY,
      paired,
      mlab: true,
    }),
    /light probes only/,
  );
});

test('one-hour full paired suite retains all app tests, two M-Lab pairs and serialized execution', async () => {
  const r = await simulate({
    durationMs: 3600000,
    policy: PAPER_TRIP_POLICY,
    paired: pairedTimes(T0, T0, 'full'),
    controls: true,
    mlab: true,
  });
  assert.equal(r.trip.validationMode, 'paired_full_shared_load');
  assert.equal(r.overlap, false);
  assert.equal(r.controls.length, 0);
  for (const type of ['icmp_burst', 'udp_echo', 'tcp_connect'])
    assert.ok(count(r.saved, type) > 40, type);
  for (const type of ['traceroute', 'cdn_fetch', 'dns_resolver'])
    assert.ok(count(r.saved, type) >= 3, type);
  for (const type of ['ndt7_download', 'ndt7_upload'])
    assert.equal(count(r.saved, type), 2, type);
  assert.equal(count(r.saved, 'download') + count(r.saved, 'upload'), 0);
  const scope = r.events.find(e => e.kind === 'validation_scope');
  assert.equal(scope.details.mode, 'paired_full_shared_load');
  assert.deepEqual(scope.details.excluded, []);
  assert.equal(scope.details.sameDeviceExecution, 'serialized');
  const withoutMlab = await simulate({
    durationMs: 1200000,
    policy: PAPER_TRIP_POLICY,
    paired: pairedTimes(T0, T0, 'full'),
  });
  assert.equal(count(withoutMlab.saved, 'ndt7_download'), 0);
  assert.ok(count(withoutMlab.saved, 'cdn_fetch') > 0);
});

test('comparison excludes different and mixed destinations instead of calculating an apparent error', () => {
  const phone = session('p', 0, 100, { phone: true });
  const baseline = session('b', 30000, 10, { target: '192.0.2.2' });
  const r = compare([phone], [baseline], []).paired.icmp_burst;
  assert.equal(r.pairs, 0);
  assert.equal(r.medianDifferenceMs, null);
  assert.equal(r.meanDifferenceMs, null);
  assert.deepEqual(r.excludedCounts, { phone: 30, baseline: 30 });
  assert.ok(r.excluded.every(e => e.reason === 'different_destination'));
  phone.measurements[0].details.samples.push({
    sequence: 1,
    rttMs: 10,
    packet: { resolvedAddress: '192.0.2.3' },
  });
  assert.equal(
    endpointOf(phone.measurements[0]).reason,
    'mixed_target_addresses',
  );
});

test('TCP compares verified socket remote IP and port, not hostnames or a different port', () => {
  const phone = session('p', 0, 10, { phone: true });
  const baseline = session('b', 30000, 10);
  for (const s of [phone, baseline])
    for (const m of s.measurements) {
      m.type = 'tcp_connect';
      m.details.samples = [{ sequence: 0, rttMs: 10 }];
      m.details.targetPort = 443;
      m.raw = {
        callbacks: [{ value: { remoteAddress: '192.0.2.1', remotePort: 443 } }],
      };
    }
  let r = compare([phone], [baseline], []).paired.tcp_connect;
  assert.equal(r.pairs, 30);
  assert.equal(r.medianDifferenceMs, 0);
  assert.ok(r.records.every(p => p.port === 443 && p.differenceMs === 0));
  for (const m of baseline.measurements) {
    m.details.targetPort = 80;
    m.raw.callbacks[0].value.remotePort = 80;
  }
  r = compare([phone], [baseline], []).paired.tcp_connect;
  assert.equal(r.pairs, 0);
  assert.ok(r.excluded.every(e => e.reason === 'different_destination'));
  delete phone.measurements[0].raw;
  assert.equal(endpointOf(phone.measurements[0]).reason, 'unknown_target');
});

test('comparison excludes other-device heavy overlap and known invalid context', () => {
  const phone = session('p', 0, 30, { phone: true });
  const baseline = session('b', 30000, 25);
  phone.measurements.push({
    type: 'cdn_fetch',
    timestamp: new Date(T0 + 25000).toISOString(),
    durationMs: 20000,
    success: true,
  });
  baseline.measurements[0].durationMs = 1000;
  const r = compare([phone], [baseline], []);
  assert.equal(r.paired.icmp_burst.pairs, 29);
  assert.ok(
    r.paired.icmp_burst.excluded.some(
      e => e.role === 'baseline' && e.reason === 'other_device_heavy_overlap',
    ),
  );
  for (const environment of [
    { vpnAllowed: true },
    { wifi: false },
    { clock: { ok: false } },
  ]) {
    const invalid = compare([phone], [baseline], [], environment).paired
      .icmp_burst;
    assert.equal(invalid.pairs, 0);
    assert.equal(invalid.meanDifferenceMs, null);
  }
  const movedPhone = session('moved', 0, 30, { phone: true });
  const stationary = session('stationary', 30000, 25);
  movedPhone.measurements[0].networkSnapshot = { publicIp: '203.0.113.1', asn: 64512 };
  for (const m of stationary.measurements) m.networkSnapshot = { publicIp: '198.51.100.7', asn: 5384 };
  const moved = compare([movedPhone], [stationary], []).paired.icmp_burst;
  assert.equal(moved.pairs, 29);
  assert.ok(moved.excluded.some(e => e.measurementId === 'moved-0' && e.reason === 'different_network'));
});

test('full paired comparison preserves a labelled shared-load cohort without weakening endpoint checks', async () => {
  const phone = session('p', 0, 30, { phone: true });
  const baseline = session('b', 30000, 25);
  baseline.session.config.validationMode = 'paired_full_shared_load';
  phone.measurements.push({
    type: 'cdn_fetch', timestamp: new Date(T0 + 25000).toISOString(),
    durationMs: 20000, success: true,
  });
  baseline.measurements[0].durationMs = 1000;
  const result = compare([phone], [baseline], []);
  assert.equal(result.paired.icmp_burst.pairs, 29);
  assert.equal(result.sharedLoad.paired.icmp_burst.pairs, 30);
  assert.equal(result.sharedLoad.paired.icmp_burst.heavyOverlapPairs, 1);
  const first = result.sharedLoad.paired.icmp_burst.records.find(row => row.phoneMeasurementId === 'p-0');
  assert.equal(first.baselineOtherDeviceHeavyOverlap, true);
  assert.equal(first.phoneOtherDeviceHeavyOverlap, false);
  assert.equal(result.comparability.sharedLoad, true);
  assert.match(markdown(result), /Shared-load pairs, including known heavy overlaps/);
  assert.equal(compare([phone], [baseline], [], { vpnAllowed: true }).sharedLoad.paired.icmp_burst.pairs, 0);
  const otherTarget = structuredClone(baseline);
  for (const m of otherTarget.measurements) m.details.samples[0].resolvedAddress = '192.0.2.5';
  assert.equal(compare([phone], [otherTarget], []).sharedLoad.paired.icmp_burst.pairs, 0);

  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'baseline-shared-load-'));
  try {
    const out = path.join(dir, 'comparison');
    await saveComparison(out, result, { sources: { phone: [], baseline: [] } });
    const csv = await readFile(path.join(out, 'shared-load-paired.csv'), 'utf8');
    assert.equal(csv.trim().split('\n').length, 31);
    assert.match(csv, /baselineOtherDeviceHeavyOverlap/);
    assert.match(csv, /true/);
    assert.equal((await verifyEvidence(out)).ok, true);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('duplicate sessions are counted once but conflicting evidence is rejected', () => {
  const s = session('p', 0, 30, { phone: true });
  assert.equal(loadSessions([s, structuredClone(s)], 'phone').length, 1);
  const changed = structuredClone(s);
  changed.measurements[0].value = 999;
  assert.throws(
    () => loadSessions([s, changed], 'phone'),
    /Conflicting exports/,
  );
});

test('resolver aborts and times out promptly without starting traceroute', async () => {
  const signal = new AbortController();
  signal.abort();
  let lookups = 0,
    probes = 0;
  const job = {
    type: 'traceroute',
    targetId: 'google_domain',
    roundId: 'test',
    timeoutMs: 10,
  };
  const run = async () => {
    probes++;
    throw new Error('must not run');
  };
  const lookup = async () => {
    lookups++;
    return new Promise(() => {});
  };
  const cancelled = await tools.paperTrace(job, {
    signal: signal.signal,
    run,
    lookup,
  });
  assert.equal(cancelled.fields.errorType, 'cancelled');
  assert.equal(lookups, 0);
  const timed = await tools.paperTrace(job, {
    signal: new AbortController().signal,
    run,
    lookup,
  });
  assert.equal(timed.fields.errorType, 'timeout');
  assert.equal(timed.runs[0].argv[0], 'node:dns.lookup');
  assert.equal(probes, 0);
  const during = new AbortController();
  const pending = tools.resolveIPv4('example.invalid', {
    signal: during.signal,
    lookup,
    timeoutMs: 20000,
  });
  during.abort();
  await assert.rejects(pending, e => e.type === 'cancelled');
});

test('DNS resolution consumes the same 45-second traceroute budget', async () => {
  let elapsed = 0,
    received;
  const result = await tools.paperTrace(
    { targetId: 'google_domain', roundId: 'test', timeoutMs: 45000 },
    {
      signal: new AbortController().signal,
      now: () => elapsed,
      lookup: async () => {
        elapsed += 19000;
        return { address: '192.0.2.1', family: 4 };
      },
      run: async (_command, _args, options) => {
        received = options.timeoutMs;
        elapsed += 26000;
        return {
          stdout: fixture('trace-linux.txt'),
          stderr: '',
          durationMs: 26000,
          code: 0,
          argv: ['traceroute'],
        };
      },
    },
  );
  assert.equal(received, 26000);
  assert.equal(result.fields.durationMs, 45000);
  assert.equal(result.fields.resolutionMs, 19000);
  assert.equal(result.runs.length, 2);
});

test('CDN totals are kept per provider rather than pooled in generic summaries', () => {
  const rows = ['google', 'cloudflare'].map((targetId, i) => ({
    type: 'cdn_fetch',
    targetId,
    success: true,
    unit: 'ms',
    value: 100 + i * 100,
  }));
  assert.equal(protocolSummary('cdn_fetch', rows).medianValue, null);
});

test('saved run has checkpoints, protocol CSVs, raw links, private files and a verifiable manifest', async () => {
  const { mkdtemp, readFile, writeFile, stat, rm } = await import(
    'node:fs/promises'
  );
  const directory = await mkdtemp(
    path.join(os.tmpdir(), 'baseline-bundle-test-'),
  );
  try {
    const output = await createOutput(directory, {
      runId: 'synthetic-test',
      config: { collectionMode: 'linux_baseline' },
      environment: { wifi: true },
    });
    await output.openSegment(0);
    await output.setContext({ asn: 64512, publicIp: '192.0.2.1' });
    const at = new Date().toISOString(),
      id = output.newId();
    const raw = await output.saveRaw(id, 'icmp_burst', [
      { argv: ['ping', '192.0.2.2'], stdout: 'synthetic', code: 0 },
    ]);
    const m = {
      id,
      sessionId: output.sessionId,
      type: 'icmp_burst',
      method: 'baseline_ping_burst',
      timestamp: at,
      targetHost: '192.0.2.2',
      success: true,
      value: 0,
      unit: 'ms',
      durationMs: 0,
      errorType: null,
      networkSnapshot: output.snapshot,
      details: {
        complete: true,
        samples: [{ sequence: 0, timestamp: at, rttMs: 0, errorType: null }],
      },
      raw: {
        library: 'ping',
        version: 'fixture',
        source: 'terminal_tool_output',
        request: { outputFile: raw, timestampNs: '18446744073709551615' },
        callbacks: [],
      },
    };
    await Promise.all([
      output.event('a', {}),
      output.event('b', {}),
      output.save(m, false),
    ]);
    const active = JSON.parse(
      await readFile(path.join(directory, 'active-segment.json'), 'utf8'),
    );
    assert.equal(active.measurements.length, 1);
    assert.equal(active.events.length, 2);
    await assert.rejects(
      createOutput(directory, {
        runId: 'overwrite',
        config: {},
        environment: {},
      }),
      /not empty/,
    );
    await output.closeSegment('periodic_upload');
    await output.openSegment(1);
    const secondId = output.newId();
    const secondRaw = await output.saveRaw(secondId, 'icmp_burst', [{ argv: ['ping', '192.0.2.2'], stdout: '', code: null, stoppedBy: 'cancelled' }]);
    await output.save({ ...m, id: secondId, sessionId: output.sessionId, success: false, value: null, errorType: 'cancelled',
      raw: { ...m.raw, request: { outputFile: secondRaw } },
      details: { complete: false, samples: [{ sequence: 0, timestamp: at, rttMs: null, errorType: 'cancelled' }] } }, false);
    const summary = await output.finish({
      startedAt: Date.now(),
      endedAt: Date.now(),
      reason: 'operator_stop',
    });
    assert.equal(summary.status, 'stopped');
    assert.equal(summary.measurements, 2);
    assert.equal(summary.failures, 0);
    assert.equal(summary.interrupted, 1);
    const aggregated = JSON.parse(
      await readFile(path.join(directory, 'baseline.json'), 'utf8'),
    );
    assert.equal(
      aggregated.sessions[0].measurements[0].raw.request.timestampNs,
      '18446744073709551615',
    );
    assert.equal(
      loadSessions(await readInputs([directory]), 'baseline').length,
      2,
    );
    const { parseCsv } = await import('../measurements/analyze.cjs');
    const csvRows = parseCsv(
      await readFile(path.join(directory, 'analysis/icmp.csv'), 'utf8'),
    ).rows;
    assert.equal(csvRows.length, 2);
    assert.equal(csvRows[0].rttMs, '0');
    assert.equal(csvRows[1].rttMs, '');
    assert.match(csvRows[1].recordPath, /^\/sessions\/1\/measurements\/0\//);
    assert.equal(
      (await stat(path.join(directory, 'analysis/icmp.csv'))).mode & 0o077,
      0,
    );
    assert.equal((await verifyEvidence(directory)).ok, true);
    const original = await fingerprint(path.join(directory, 'report.md'));
    assert.ok(original.bytes > 0 && original.sha256.length === 64);
    await writeFile(path.join(directory, 'report.md'), 'changed');
    assert.ok(
      (await verifyEvidence(directory)).issues.some(
        e => e.path === 'report.md' && e.reason === 'content_changed',
      ),
    );
    await rm(path.join(directory, raw));
    assert.ok(
      (await verifyEvidence(directory)).issues.some(
        e => e.path === raw && e.reason === 'missing_file',
      ),
    );
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('unexpected errors retain measurements and mark the run incomplete', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const directory = await mkdtemp(
    path.join(os.tmpdir(), 'baseline-error-test-'),
  );
  try {
    const output = await createOutput(directory, {
      runId: 'error-test',
      config: {},
      environment: {},
    });
    await output.openSegment(0);
    await output.event('still_useful_evidence', { reason: 'fixture' });
    const result = await output.finish(
      { startedAt: Date.now(), endedAt: Date.now() },
      { error: new Error('synthetic failure') },
    );
    assert.equal(result.status, 'error');
    const run = JSON.parse(
      await readFile(path.join(directory, 'run.json'), 'utf8'),
    );
    assert.equal(run.error, 'synthetic failure');
    const segment = JSON.parse(
      await readFile(path.join(directory, 'segment-000.json'), 'utf8'),
    );
    assert.equal(segment.session.state, 'interrupted');
    assert.equal(segment.events[0].kind, 'still_useful_evidence');
    assert.equal((await verifyEvidence(directory)).ok, true);
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('comparison saves individual pairs, exclusion reasons and exact inputs without overwriting', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const dir = await mkdtemp(
    path.join(os.tmpdir(), 'baseline-comparison-test-'),
  );
  try {
    const phone = [session('p', 0, 30, { phone: true })],
      baseline = [session('b', 30000, 25)];
    const result = compare(phone, baseline, []);
    await saveComparison(dir, result, {
      phoneSessions: phone,
      baselineSessions: baseline,
      sources: {},
    });
    assert.equal((await verifyEvidence(dir)).ok, true);
    const { parseCsv } = await import('../measurements/analyze.cjs');
    const pairs = parseCsv(
      await readFile(path.join(dir, 'paired.csv'), 'utf8'),
    ).rows;
    assert.equal(pairs.length, 30);
    assert.equal(pairs[0].differenceMs, '5');
    assert.equal(pairs[0].phoneMeasurementId, 'p-0');
    const inputs = JSON.parse(
      await readFile(path.join(dir, 'inputs.json'), 'utf8'),
    );
    assert.deepEqual(inputs.phoneSessions, phone);
    await assert.rejects(saveComparison(dir, result, {}), /not empty/);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('process output truncation is bounded and explicitly marked in raw evidence', async () => {
  const result = await tools.exec(process.execPath, ['-e', "process.stdout.write('x'.repeat(8*1024*1024+65536));process.stderr.write('example')"], { timeoutMs: 5000 });
  assert.equal(result.code, 0);
  assert.equal(Buffer.byteLength(result.stdout), 8 * 1024 * 1024);
  assert.equal(result.outputCapture.stdoutTruncated, true);
  assert.equal(result.outputCapture.stdoutBytes, 8 * 1024 * 1024 + 65536);
  assert.equal(result.outputCapture.stderrTruncated, false);
  assert.equal(result.stderr, 'example');
});

test('comparison CLI accepts whole trips, verifies evidence and refuses modified baseline files', async () => {
  const { mkdtemp, mkdir, readFile, writeFile, rm } = await import('node:fs/promises');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'baseline-cli-test-'));
  const baseDir = path.join(directory, 'baseline');
  try {
    await mkdir(baseDir);
    const output = await createOutput(baseDir, { runId: 'synthetic-cli-test', config: { collectionMode: 'linux_baseline' }, environment: { wifi: true, clock: { ok: true } } });
    await output.openSegment(0);
    await output.setContext({ publicIp: '192.0.2.1', asn: 64512 });
    const id = output.newId();
    const at = new Date().toISOString();
    const raw = await output.saveRaw(id, 'icmp_burst', [{ argv: ['ping'], stdout: 'synthetic fixture only', code: 0 }]);
    await output.save({ id, sessionId: output.sessionId, type: 'icmp_burst', method: 'baseline_ping_burst',
      timestamp: at, success: true, value: 25, unit: 'ms', durationMs: 0, targetHost: '192.0.2.2',
      networkSnapshot: output.snapshot, details: { complete: true, samples: [{ sequence: 0, timestamp: at, rttMs: 25, resolvedAddress: '192.0.2.2' }] },
      raw: { library: 'ping', version: 'fixture', source: 'terminal_tool_output', request: { outputFile: raw }, callbacks: [] } }, false);
    await output.finish({ startedAt: Date.now(), endedAt: Date.now(), reason: 'duration_reached' });
    const baseline = JSON.parse(await readFile(path.join(baseDir, 'baseline.json'), 'utf8'));
    const phoneSession = structuredClone(baseline.sessions[0]);
    phoneSession.session.config.collectionMode = 'flight_auto';
    phoneSession.session.id = 'synthetic-phone';
    phoneSession.measurements[0].id = 'synthetic-phone-probe';
    phoneSession.measurements[0].value = 30;
    const phoneFile = path.join(directory, 'phone-trip.json');
    await writeFile(phoneFile, JSON.stringify({ trip: { id: 'synthetic-trip', collectionMode: 'ground_test' }, segments: [phoneSession] }));
    const args = ['--experimental-strip-types', '--no-warnings', path.join(path.dirname(fileURLToPath(import.meta.url)), 'compare.mjs'), '--phone', phoneFile, '--baseline', baseDir, '--out'];
    const out = path.join(directory, 'comparison');
    const success = await tools.exec(process.execPath, [...args, out], { timeoutMs: 5000 });
    assert.equal(success.code, 0, success.stderr);
    const inputs = JSON.parse(await readFile(path.join(out, 'inputs.json'), 'utf8'));
    assert.equal(inputs.baselineIntegrity, 'verified');
    assert.equal(inputs.sources.phone[0].sha256, (await fingerprint(phoneFile)).sha256);
    const report = JSON.parse(await readFile(path.join(out, 'comparison.json'), 'utf8'));
    assert.equal(report.paired.icmp_burst.medianDifferenceMs, 5);
    await writeFile(path.join(baseDir, 'summary.json'), '{}');
    const refused = await tools.exec(process.execPath, [...args, path.join(directory, 'refused')], { timeoutMs: 5000 });
    assert.notEqual(refused.code, 0);
    assert.match(refused.stderr, /integrity verification failed/i);
  } finally { await rm(directory, { recursive: true }); }
});

test('configured M-Lab reservation remains exclusive after early completion, without upload-boundary pauses', async () => {
  const r = await simulate({
    durationMs: 3600000,
    policy: PAPER_TRIP_POLICY,
    controls: false,
    mlab: true,
  });
  const admission = r.events.find(e => e.kind === 'round_window_admission');
  assert.equal(admission.details.window.admitted, true);
  const w = admission.details.window;
  const overlap = r.saved.filter(
    m =>
      !m.type.startsWith('ndt7_') &&
      Date.parse(m.scheduling.startedAt) < w.endAt &&
      Date.parse(m.scheduling.callbackAt) > w.startAt,
  );
  assert.deepEqual(overlap, []);
  assert.equal(r.events.filter(e => e.kind === 'upload_pause').length, 0);
  assert.equal(r.saved.filter(m => m.type === 'ndt7_download').length, 2);
  assert.ok(
    r.events.some(
      e =>
        e.kind === 'round_window_released' && e.details.releasedAt >= w.endAt,
    ),
  );
  assert.equal(r.overlap, false);
});
test('no publication authorization means normal rounds with no planned light exclusion', async () => {
  const r = await simulate({
    durationMs: 3600000,
    policy: PAPER_TRIP_POLICY,
    controls: false,
    mlab: false,
  });
  assert.equal(
    r.events.filter(e => e.kind === 'round_window_started').length,
    0,
  );
  assert.equal(r.saved.filter(m => m.type === 'icmp_burst').length >= 58, true);
  assert.ok(
    r.events.some(
      e =>
        e.kind === 'round_window_admission' &&
        e.details.window.admitted === false,
    ),
  );
});
test('a ninety-second final CDN request delays the control without entering the M-Lab window', async () => {
  const r = await simulate(
    {
      durationMs: 20 * 60000,
      policy: PAPER_TRIP_POLICY,
      controls: false,
      mlab: true,
    },
    {
      duration: (type, _at, job) =>
        type === 'cdn_fetch' &&
        (job.scheduledAt - T0 - QUALIFICATION_MS) % 900000 === 600000
          ? 90000
          : undefined,
      result: (type, base) =>
        type === 'cdn_fetch' && base.durationMs === 90000
          ? { success: false, errorType: 'timeout' }
          : {},
    },
  );
  assert.equal(r.overlap, false);
  assert.ok(
    r.saved.some(m => m.type === 'cdn_fetch' && m.durationMs === 90000),
  );
  const w = r.events.find(e => e.kind === 'round_window_admission').details
    .window;
  assert.ok(
    r.saved
      .filter(m => !m.type.startsWith('ndt7_'))
      .every(
        m =>
          Date.parse(m.scheduling.callbackAt) <= w.startAt ||
          Date.parse(m.scheduling.startedAt) >= w.endAt,
      ),
  );
});

test('late queued UDP work cannot cross a newly admitted exclusive window', async () => {
  // Slow preceding ICMP dispatches UDP after its original grid time. The actual
  // ordinary deadline guard, rather than the nominal timestamp alone, applies.
  const r = await simulate(
    {
      durationMs: 20 * 60000,
      policy: PAPER_TRIP_POLICY,
      controls: false,
      mlab: true,
    },
    {
      duration: (type, at) =>
        type === 'icmp_burst' &&
        at > QUALIFICATION_MS + 11 * 60000 &&
        at < QUALIFICATION_MS + 12 * 60000
          ? 35000
          : undefined,
    },
  );
  const window = r.events.find(e => e.kind === 'round_window_admission').details
    .window;
  assert.ok(
    r.saved
      .filter(m => !m.type.startsWith('ndt7_'))
      .every(
        m =>
          Date.parse(m.scheduling.callbackAt) <= window.startAt ||
          Date.parse(m.scheduling.startedAt) >= window.endAt,
      ),
  );
});

test('ICMP terminal traceroute replies are labelled independently of UDP port-unreachable inference', () => {
  const output = {
    stderr: 'traceroute to facebook.com (192.0.2.1), 20 hops max',
    stdout: ' 1  192.0.2.1  10.0 ms  11.0 ms  12.0 ms\n',
  };
  assert.ok(
    tools
      .parseTraceroute(output, 'icmp')
      .samples.every(s => s.kind === 'echo_reply'),
  );
});

test('configured primary and fixed-control TCP destinations reach curl with their own ports and truthful labels', async () => {
  const suite = structuredClone(SUITE);
  suite.light.tcpHost = 'tcp.example.org';
  suite.light.tcpPort = 8443;
  suite.light.control.host = '198.51.100.77';
  suite.light.control.tcpPort = 9443;
  const commands = [];
  const output = {
    newId: () => 'a'.repeat(32), sessionId: 'segment', snapshot: {},
    saveRaw: async () => 'raw/fixture.json',
  };
  const runner = createRunner({}, output, { curl: 'fixture' }, {
    suite,
    toolset: { ...tools, tcpConnect: (url, options) => tools.tcpConnect(url, {
      ...options,
      run: async (command, args) => {
        commands.push([command, ...args]);
        return { argv: [command, ...args], durationMs: 30, code: 60,
          stdout: JSON.stringify({ remote_ip: url.includes('198.51.100.77') ? '198.51.100.77' : '192.0.2.10',
            time_namelookup: 0.002, time_connect: 0.025, time_total: 0.03, exitcode: 60 }),
          stderr: 'TLS failure after a valid TCP connection' };
      },
    }) },
  });
  const options = { timeoutMs: 12000, signal: new AbortController().signal };
  const primary = await runner('tcp_connect', options);
  const control = await runner('tcp_connect', { ...options,
    paperJob: { targetId: suite.light.control.id, roundId: 0 } });
  assert.equal(commands[0].at(-1), 'https://tcp.example.org:8443');
  assert.equal(commands[1].at(-1), 'https://198.51.100.77:9443');
  assert.equal(primary.targetHost, 'tcp.example.org');
  assert.equal(primary.details.targetPort, 8443);
  assert.equal(primary.targetRole, 'primary');
  assert.equal(control.targetHost, '198.51.100.77');
  assert.equal(control.details.targetPort, 9443);
  assert.equal(control.targetRole, 'fixed_control');
  assert.equal(control.baseline.resolvedAddress, '198.51.100.77');
  assert.equal(control.success, true, 'a later TLS failure does not erase the TCP connection');
  assert.equal(tcpTarget('fixed_control', suite).url, commands[1].at(-1));
});

test('preflight covers independently configured ICMP/TCP and control destinations for the enabled scope', () => {
  const suite = structuredClone(SUITE);
  suite.light.icmpHost = 'icmp.example.org';
  suite.light.tcpHost = 'tcp.example.org';
  const settings = { probeUrl: 'https://probe.example.org', udpHost: '192.0.2.5', paired: true, pairedSuite: 'full' };
  const full = new Map(preflightTargets(settings, suite));
  assert.equal(full.get('google'), 'icmp.example.org');
  assert.equal(full.get('tcp_primary'), 'tcp.example.org');
  assert.equal(full.get('fixed_control'), SUITE.light.control.host);
  assert.ok(full.has('resolver'));
  assert.equal([...full.keys()].filter(k => k.startsWith('trace:')).length, 5);
  const light = new Map(preflightTargets({ ...settings, pairedSuite: 'light' }, suite));
  assert.equal(light.has('fixed_control'), false);
  assert.equal(light.has('resolver'), false);
  assert.equal(light.get('tcp_primary'), 'tcp.example.org');
});

test('ninety-minute current reference runs execute two initial M-Lab pairs and keep the last pair status current', async () => {
  const r = await simulate({ durationMs: 90 * 60000, policy: PAPER_TRIP_POLICY, controls: false, mlab: true });
  const starts = r.saved.filter(m => m.type === 'ndt7_download').map(start);
  assert.equal(starts.length, 2);
  assert.equal(starts[1] - starts[0], 1800000);
  assert.equal(r.saved.filter(m => m.type === 'ndt7_upload').length, 2);
  assert.equal(r.trip.mlab.status, 'complete');
  assert.equal(r.overlap, false);
  assert.equal(r.events.some(e => e.kind === 'upload_pause'), false);
});
test('after the early second pair the reference returns to hourly slots across segment boundaries', async () => {
  const r = await simulate({ durationMs: 150 * 60000, policy: PAPER_TRIP_POLICY, controls: false, mlab: true });
  const starts = r.saved.filter(m => m.type === 'ndt7_download').map(start);
  assert.equal(starts.length, 3);
  assert.equal(starts[1] - starts[0], 1800000);
  assert.equal(starts[2] - starts[1], 3600000);
  assert.equal(r.overlap, false);
});

test('reference summary retains separate target medians instead of pooling primary and fixed-control latency', () => {
  const rows = [
    { type: 'icmp_burst', targetRole: 'primary', targetHost: 'google.com', success: true, value: 25,
      details: { samples: [{ rttMs: 25 }] } },
    { type: 'icmp_burst', targetRole: 'fixed_control', targetHost: '142.250.190.238', success: true, value: 275,
      details: { samples: [{ rttMs: 275 }] } },
    { type: 'tcp_connect', targetRole: 'primary', targetHost: 'tcp.example.org', success: true, value: 0,
      details: { targetPort: 443, samples: [{ rttMs: 0 }] } },
    { type: 'tcp_connect', targetRole: 'primary', targetHost: 'tcp.example.org', success: true, value: 20,
      details: { targetPort: 8443, samples: [{ rttMs: 20 }] } },
  ];
  assert.equal(protocolSummary('icmp_burst', rows).medianMs, null);
  assert.equal(protocolSummary('tcp_connect', rows).medianMs, null);
  const targets = targetSummaries(rows);
  assert.equal(targets.length, 4);
  assert.deepEqual(targets.map(t => t.medianMs), [25, 275, 0, 20]);
  assert.deepEqual(targets.filter(t => t.type === 'tcp_connect').map(t => t.targetPort), [443, 8443]);
});

test('NDT7 uses an explicit executable path and preserves both time-based directions without a byte threshold', async () => {
  let invoked;
  const result = await tools.ndt7('v0.10.1', {
    timeoutMs: 60000,
    command: '/private/fixture-tools/ndt7-client',
    run: async (command, args) => {
      invoked = [command, ...args];
      return { stdout: fixture('ndt7.jsonl'), stderr: '', code: 0, durationMs: 21000, argv: invoked };
    },
  });
  assert.deepEqual(invoked, ['/private/fixture-tools/ndt7-client', '-format=json']);
  assert.equal(result.pair.length, 2);
  assert.ok(result.pair.every(m => m.reference.byteThreshold === null));
});
