#!/usr/bin/env node
import { createMlabLedger } from './mlab-ledger.mjs';
import {
  SUITE,
  resolveSuite,
  configHash,
} from '../../src/config/suiteConfig.ts';
/** Baseline runner. See docs/measurements/validation.md. Nothing is uploaded. */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { COLLECTOR_POLICY } from '../../src/trips/scheduler.ts';
import {
  PAPER_TRIP_POLICY,
  PILOT_TRIP_POLICY,
  PROVIDERS,
} from '../../src/trips/model.ts';
import { PAPER_REGISTRY } from '../../src/measurements/paperSuite.ts';
import * as tools from './tools.mjs';
import {
  CONTROLS,
  DEFAULT_UPLOAD_PAUSE_MS,
  QUALIFICATION_MS,
  pairedTimes,
  realClock,
  runSchedule,
} from './schedule.mjs';
import { createOutput } from './results.mjs';
import { fingerprint } from './evidence.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const GOOGLE = SUITE.light.icmpHost;
const VERSION = 'baseline-6';
const HELP = `Usage: npm run baseline:run -- [options]

  --duration 1h              how long to run (s, m or h)
  --check                    run the preflight checks only
  --phone-qualified-at TIME  run beside the phone; HH:MM:SS or ISO qualification time
  --phone-started-at TIME    coordinate Start buttons; qualification is explicitly assumed +60 s
  --paired-suite full|light  full suite on the shared link (default); light preserves the 30 s shift
  --accept-mlab              enable the configured NDT7 windows. Publishes your public IP and results
                             to M-Lab, subject to shared count/spacing guards with no byte cap.
  --upload-pause 22s         simulated gap for historical policies only; current rounds have no fixed pause
  --no-control               skip the extra router and lab-server probes
  --pcap                     also capture probe packets with tcpdump (needs root)
  --probe-url, --udp-host, --udp-port, --env FILE, --out DIR
  --ndt7-client FILE         explicit CLI path; otherwise use build/validation-tools/bin or PATH
  --allow-vpn                testing only; results are marked not comparable`;

export function duration(text) {
  const match = /^(\d+(?:\.\d+)?)(s|m|h)$/.exec(text ?? '');
  if (!match)
    throw new Error(`Use a duration such as 90s, 20m or 1h (got ${text}).`);
  return Number(match[1]) * { s: 1000, m: 60000, h: 3600000 }[match[2]];
}
export function clockTime(text, now = new Date()) {
  const match = /^(\d{1,2}):(\d\d)(?::(\d\d))?$/.exec(text);
  if (!match) {
    const at = Date.parse(text);
    if (!Number.isFinite(at)) throw new Error('Use HH:MM:SS or an ISO time.');
    return at;
  }
  const at = new Date(now);
  at.setHours(Number(match[1]), Number(match[2]), Number(match[3] ?? 0), 0);
  // Just after midnight, a late-evening time means yesterday.
  if (at - now > 12 * 3600000) at.setDate(at.getDate() - 1);
  return at.getTime();
}
/** Reads only the named public keys; everything else in the file is ignored. */
export function envValues(text, keys) {
  const found = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && keys.includes(match[1]))
      found[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return found;
}
export const isTunnel = name =>
  /^(utun|tun|tap|ppp|ipsec|wg|gpd|cscotun|tailscale|zt|nordlynx|proton)/i.test(
    name ?? '',
  );

/** Keep the configured destination separate from any address discovered by curl. */
export function tcpTarget(role = 'primary', suite = SUITE) {
  const control = role === 'fixed_control';
  const host = control ? suite.light.control.host : suite.light.tcpHost;
  const port = control ? suite.light.control.tcpPort : suite.light.tcpPort;
  const authority = net.isIPv6(host) ? `[${host}]` : host;
  return { host, port, url: `https://${authority}:${port}` };
}

export function preflightTargets(settings, suite = SUITE) {
  const pairedLight = settings.paired && settings.pairedSuite !== 'full';
  return [
    ['google', suite.light.icmpHost], // Historical environment key, also used by comparisons.
    ['tcp_primary', suite.light.tcpHost],
    ['probe', new URL(settings.probeUrl).hostname],
    ['udp', settings.udpHost],
    ...(pairedLight
      ? []
      : [
          ['fixed_control', suite.light.control.host],
          ...suite.traceroute.targets.map(t => [`trace:${t.id}`, t.host]),
          ...suite.cdn.targets.map(t => [
            `cdn:${t.id}`,
            new URL(t.url).hostname,
          ]),
          ['resolver', `preflight.${suite.resolver.domain}`],
        ]),
  ];
}

/** Explicit scope is saved in every segment; M-Lab still requires publication consent. */
export function pairingSettings(values) {
  if (values['phone-qualified-at'] && values['phone-started-at'])
    throw new Error(
      'Use either --phone-qualified-at or --phone-started-at, not both.',
    );
  const paired = !!(values['phone-qualified-at'] || values['phone-started-at']);
  const pairedSuite = values['paired-suite'] ?? 'full';
  if (!['full', 'light'].includes(pairedSuite))
    throw new Error('--paired-suite must be full or light.');
  if (values['paired-suite'] && !paired)
    throw new Error(
      '--paired-suite requires --phone-qualified-at or --phone-started-at.',
    );
  if (paired && pairedSuite === 'light' && values['accept-mlab'])
    throw new Error(
      'Light paired runs exclude M-Lab. Use --paired-suite full --accept-mlab.',
    );
  return { paired, pairedSuite: paired ? pairedSuite : null };
}

async function routeTo(address) {
  const darwin = process.platform === 'darwin';
  const result = darwin
    ? await tools.exec('route', ['-n', 'get', address], { timeoutMs: 5000 })
    : await tools.exec('ip', ['-4', 'route', 'get', address], {
        timeoutMs: 5000,
      });
  return parseRoute(result.stdout);
}
/** macOS `route get` and Linux `ip route get`. No gateway means the target is on-link. */
export function parseRoute(text) {
  return {
    interface:
      (/interface:\s*(\S+)/.exec(text) ?? /\bdev (\S+)/.exec(text))?.[1] ??
      null,
    gateway:
      (/gateway:\s*([0-9.]+)\s/.exec(text) ??
        /\bvia ([0-9.]+)\s/.exec(text))?.[1] ?? null,
  };
}
async function isWifi(name) {
  if (process.platform !== 'darwin')
    return existsSync(`/sys/class/net/${name}/wireless`);
  const { stdout } = await tools.exec(
    'networksetup',
    ['-listallhardwareports'],
    { timeoutMs: 5000 },
  );
  return new RegExp(`Hardware Port: Wi-Fi\\nDevice: ${name}\\n`).test(stdout);
}
async function firstLine(command, args) {
  const r = await tools.exec(command, args, { timeoutMs: 5000 });
  return r.spawnError
    ? null
    : (r.stdout || r.stderr).trim().split('\n')[0].slice(0, 160);
}
async function clockState() {
  if (process.platform === 'darwin') {
    const r = await tools.exec('sntp', ['-t', '3', 'time.apple.com'], {
      timeoutMs: 6000,
    });
    const offset = /([+-]\d+\.\d+)\s+\+\/-/.exec(r.stdout)?.[1];
    return offset
      ? {
          source: 'sntp',
          offsetSeconds: Number(offset),
          ok: Math.abs(Number(offset)) < 1,
        }
      : { source: 'sntp', ok: null };
  }
  const r = await tools.exec(
    'timedatectl',
    ['show', '-p', 'NTPSynchronized', '--value'],
    { timeoutMs: 5000 },
  );
  return {
    source: 'timedatectl',
    ok: r.spawnError ? null : r.stdout.trim() === 'yes',
  };
}

export async function preflight(settings) {
  const pairedLight = settings.paired && settings.pairedSuite !== 'full';
  const problems = [];
  const warnings = [];
  let ndt7Info = null;
  const versions = {
    ping:
      process.platform === 'darwin'
        ? `macOS ${os.release()} ping`
        : await firstLine('ping', ['-V']),
    traceroute:
      process.platform === 'darwin'
        ? `macOS ${os.release()} traceroute`
        : await firstLine('traceroute', ['--version']),
    curl: await firstLine('curl', ['--version']),
    python3: await firstLine('python3', ['--version']),
  };
  for (const tool of pairedLight
    ? ['curl', 'python3', 'ping']
    : ['traceroute', 'curl', 'python3', 'ping'])
    if (!versions[tool]) problems.push(`${tool} is not installed.`);
  if (process.platform !== 'darwin') {
    if (versions.ping && !/iputils/i.test(versions.ping))
      problems.push('ping must be the iputils version.');
    if (
      !pairedLight &&
      versions.traceroute &&
      !/Modern traceroute/i.test(versions.traceroute)
    )
      problems.push(
        'traceroute must be the "Modern traceroute for Linux" package, not inetutils or busybox.',
      );
  }
  if (settings.mlab) {
    const command = settings.ndt7Command ?? 'ndt7-client';
    const r = await tools.exec(command, ['-h'], { timeoutMs: 5000 });
    if (r.spawnError)
      problems.push(
        'ndt7-client is not installed: go install github.com/m-lab/ndt7-client-go/cmd/ndt7-client@v0.10.1',
      );
    const metadata = r.spawnError
      ? null
      : await tools.exec('go', ['version', '-m', command], { timeoutMs: 5000 });
    const observed = /\bmod\s+github\.com\/m-lab\/ndt7-client-go\s+(v\S+)/.exec(
      metadata?.stdout ?? '',
    )?.[1];
    versions.ndt7 = observed ?? process.env.NDT7_CLIENT_VERSION ?? 'unrecorded';
    ndt7Info = {
      command,
      versionSource: observed
        ? 'go_build_metadata'
        : process.env.NDT7_CLIENT_VERSION
        ? 'operator_declared'
        : 'unrecorded',
    };
    if (!r.spawnError && versions.ndt7 === 'unrecorded')
      warnings.push(
        'NDT7 CLI version could not be read; set NDT7_CLIENT_VERSION to the installed version.',
      );
  }
  const targets = {};
  const interfaces = new Set();
  const requestedTargets = preflightTargets(settings);
  for (const [name, host] of requestedTargets) {
    const address = net.isIP(host)
      ? host
      : await tools.resolveIPv4(host, { timeoutMs: 10000 }).then(
          r => r.address,
          () => null,
        );
    if (!address) {
      problems.push(`Cannot resolve ${name} target.`);
      continue;
    }
    const { interface: via, gateway } = await routeTo(address);
    targets[name] = { host, address, interface: via, gateway };
    if (via) interfaces.add(via);
    // Split tunnels can carry only some targets, so each one is checked.
    if (isTunnel(via))
      (settings.allowVpn ? warnings : problems).push(
        `A VPN or tunnel (${via}) carries the ${name} target. Direct-Wi-Fi validation requires VPN off; --allow-vpn records an explicitly non-comparable route test.`,
      );
  }
  const external = [...interfaces].filter(i => !/^lo/.test(i));
  if (external.length > 1)
    warnings.push(`Targets use different interfaces: ${external.join(', ')}.`);
  const wifi = external.length === 1 && (await isWifi(external[0]));
  if (!wifi)
    warnings.push(
      'The route is not a single Wi-Fi interface, so it may differ from the phone.',
    );
  // A router may ignore pings. Probing it anyway would use up the other controls' time.
  const gateway = targets.google?.gateway ?? null;
  let gatewayAnswers = false;
  if (settings.controls && gateway && !isTunnel(targets.google.interface))
    for (let i = 0; i < 3 && !gatewayAnswers; i++)
      gatewayAnswers =
        tools.parsePing(
          await tools.exec('ping', tools.pingArgs(gateway), {
            timeoutMs: 5000,
          }),
        ).rttMs !== null;
  if (settings.controls && !gatewayAnswers)
    warnings.push(
      'The local router does not answer pings, so the router probe is off.',
    );
  const clock = await clockState();
  if (clock.ok !== true)
    warnings.push(
      clock.ok === false
        ? 'The computer clock is not synchronised; matching with the phone will be unreliable.'
        : 'Clock synchronisation could not be checked.',
    );
  const context = await tools.fetchContext(settings.probeUrl, {
    timeoutMs: COLLECTOR_POLICY.identityTimeoutMs,
  });
  const probe = await tools.probeRegion(settings.probeUrl, {
    timeoutMs: COLLECTOR_POLICY.identityTimeoutMs,
  });
  if (!probe.ok)
    problems.push(
      'The probe server did not answer as a SkyMeasure probe server.',
    );
  if (!context.value)
    problems.push(
      'The probe server did not return a valid /api/v1/context reply.',
    );
  return {
    problems,
    warnings,
    environment: {
      platform: process.platform,
      release: os.release(),
      node: process.version,
      versions,
      ndt7: ndt7Info,
      targets,
      interface: external[0] ?? null,
      gateway,
      gatewayAnswers,
      wifi,
      clock,
      publicIp: context.value?.publicIp ?? null,
      asn: context.value?.asn ?? null,
      provider: PROVIDERS[context.value?.asn] ?? null,
      probeRegion: probe.region,
      vpnAllowed: settings.allowVpn,
    },
  };
}

// Kept as an export for existing callers and fixtures.
export { createOutput } from './results.mjs';

export function createRunner(
  settings,
  output,
  versions,
  { suite = SUITE, toolset = tools } = {},
) {
  return async (type, { timeoutMs, signal, paperJob }) => {
    const id = output.newId();
    const sessionId = output.sessionId;
    const networkSnapshot = output.snapshot;
    const targetRole =
      paperJob?.targetId === suite.light.control.id
        ? 'fixed_control'
        : 'primary';
    const probe = {
      icmp_burst: () =>
        toolset.icmpBurst(
          targetRole === 'fixed_control'
            ? suite.light.control.host
            : suite.light.icmpHost,
          { signal },
        ),
      udp_echo: () =>
        toolset.udpEcho(settings.udpHost, settings.udpPort, id, { signal }),
      tcp_connect: () =>
        toolset.tcpConnect(tcpTarget(targetRole, suite).url, {
          signal,
          timeoutMs,
        }),
      traceroute: () =>
        paperJob
          ? toolset.paperTrace(paperJob, { signal })
          : toolset.traceroute(suite.light.icmpHost, { signal }),
      cdn_fetch: () => toolset.paperHttp(paperJob, { signal }),
      dns_resolver: () => toolset.paperHttp(paperJob, { signal }),
      download: () =>
        toolset.transfer(
          'download',
          settings.probeUrl,
          PILOT_TRIP_POLICY.downloadBytes,
          id,
          { signal, timeoutMs },
        ),
      upload: () =>
        toolset.transfer(
          'upload',
          settings.probeUrl,
          PILOT_TRIP_POLICY.uploadBytes,
          id,
          { signal, timeoutMs },
        ),
      ndt7_download: async () => {
        const quota = settings.mlabLedger
          ? await settings.mlabLedger
              .reserve(
                id,
                paperJob?.tripId
                  ? { tripId: paperJob.tripId, roundIndex: paperJob.roundIndex }
                  : undefined,
              )
              .catch(() => ({ allowed: false, reason: 'STORAGE' }))
          : { allowed: true };
        if (!quota.allowed)
          return {
            runs: [],
            pair: ['download', 'upload'].map(direction => ({
              type: `ndt7_${direction}`,
              success: false,
              value: null,
              unit: 'Mbps',
              errorType: 'skipped',
              errorMessage: quota.reason,
              durationMs: 0,
              timestamp: new Date().toISOString(),
            })),
          };
        const result = await toolset.ndt7(versions.ndt7, {
          signal,
          timeoutMs,
          command: settings.ndt7Command ?? 'ndt7-client',
          onUsage: usage => settings.mlabLedger?.observe(id, usage),
        });
        let uncertain = false;
        if (settings.mlabLedger)
          await settings.mlabLedger
            .finish(
              id,
              result.usage,
              result.pair.every(r => r.success),
              result.pair.every(r => r.success) ? 'complete' : 'interrupted',
            )
            .catch(() => {
              uncertain = true;
            });
        for (const row of result.pair)
          Object.assign((row.reference ??= {}), {
            runId: id,
            profile: suite.mlab.profile,
            frequencyLedger: await settings.mlabLedger?.admission(),
            ledgerUncertain: uncertain,
          });
        return result;
      },
      control_gateway: () => toolset.icmpBurst(settings.gateway, { signal }),
      control_icmp: () => toolset.icmpBurst(settings.udpHost, { signal }),
      control_tcp: () =>
        toolset.tcpConnect(settings.probeUrl, { signal, timeoutMs }),
    }[type];
    const methods = {
      icmp_burst: 'baseline_ping_burst',
      udp_echo: 'baseline_udp_echo_python',
      tcp_connect: 'baseline_curl_tcp_connect',
      traceroute:
        PAPER_REGISTRY.traces.find(t => t.id === paperJob?.targetId)
          ?.protocol === 'icmp'
          ? 'baseline_icmp_traceroute'
          : 'baseline_udp_traceroute',
      cdn_fetch: 'baseline_curl_cdn_phases',
      dns_resolver: 'baseline_curl_resolver_discovery',
      download: 'baseline_curl_download',
      upload: 'baseline_curl_upload',
      ndt7_download: 'baseline_ndt7_client',
      control_gateway: 'baseline_ping_burst',
      control_icmp: 'baseline_ping_burst',
      control_tcp: 'baseline_curl_tcp_connect',
    };
    const toolName =
      {
        icmp_burst: 'ping',
        control_icmp: 'ping',
        control_gateway: 'ping',
        udp_echo: 'python3',
        traceroute: 'traceroute',
        ndt7_download: 'ndt7',
      }[type] ?? 'curl';
    const result = await probe();
    const outputFile = await output.saveRaw(id, type, result.runs);
    const finishRow = (fields, rowId) => ({
      id: rowId,
      sessionId,
      type,
      errorMessage: null,
      httpStatus: null,
      probeServer: fields.targetHost ?? '',
      probeRegion: null,
      networkSnapshot,
      method: methods[type],
      ...fields,
      ...(['icmp_burst', 'tcp_connect'].includes(type)
        ? {
            targetRole,
            targetId: paperJob?.targetId ?? 'google_primary',
            roundId: paperJob?.roundId,
          }
        : {}),
      raw: {
        library: toolName,
        version: versions[toolName] ?? 'unrecorded',
        source: 'terminal_tool_output',
        request: {
          argv: result.runs[0]?.argv ?? [],
          commands: result.runs.length,
          outputFile,
        },
        callbacks: [],
        unavailable: ['clientIpPacketCapture', 'hardwareTransmitTimestamp'],
      },
      state: 'completed',
    });
    if (result.pair)
      return result.pair.map((fields, i) =>
        finishRow(fields, i ? output.newId() : id),
      );
    return finishRow({ ...result.fields, type }, id);
  };
}

function background(command, args) {
  const child = spawn(command, args, { stdio: 'ignore' });
  const state = { command, failed: false };
  const exited = new Promise(resolve => {
    child.once('error', error => {
      state.failed = true;
      state.finished = true;
      state.error = error.message;
      resolve();
    });
    child.once('exit', (code, signal) => {
      state.finished = true;
      state.exitCode = code;
      state.signal = signal;
      if (code) state.failed = true;
      resolve();
    });
  });
  return {
    state,
    stop: async () => {
      if (state.finished) return;
      child.kill('SIGINT');
      const timer = setTimeout(() => {
        state.forcedStop = true;
        child.kill('SIGKILL');
      }, 3000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

async function main() {
  process.umask(0o077);
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      check: { type: 'boolean' },
      duration: { type: 'string', default: '1h' },
      'upload-pause': {
        type: 'string',
        default: `${DEFAULT_UPLOAD_PAUSE_MS / 1000}s`,
      },
      'phone-qualified-at': { type: 'string' },
      'phone-started-at': { type: 'string' },
      'paired-suite': { type: 'string' },
      'accept-mlab': { type: 'boolean', default: false },
      'no-control': { type: 'boolean', default: false },
      'allow-vpn': { type: 'boolean', default: false },
      pcap: { type: 'boolean', default: false },
      'probe-url': { type: 'string' },
      'udp-host': { type: 'string' },
      'udp-port': { type: 'string' },
      'ndt7-client': { type: 'string' },
      env: {
        type: 'string',
        default: path.join(root, '.env.skymeasure.local'),
      },
      out: { type: 'string' },
    },
  });
  if (values.help) return console.log(HELP);
  const publicConfig = JSON.parse(
    await readFile(path.join(root, 'src/config/public.json'), 'utf8'),
  );
  const env = envValues(await readFile(values.env, 'utf8').catch(() => ''), [
    'SKYMEASURE_PROBE_URL',
    'SKYMEASURE_UDP_IPV4',
  ]);
  const settings = {
    ndt7Command:
      values['ndt7-client'] ??
      (existsSync(path.join(root, 'build/validation-tools/bin/ndt7-client'))
        ? path.join(root, 'build/validation-tools/bin/ndt7-client')
        : 'ndt7-client'),
    probeUrl: (values['probe-url'] ?? env.SKYMEASURE_PROBE_URL ?? '').replace(
      /\/$/,
      '',
    ),
    udpHost: values['udp-host'] ?? env.SKYMEASURE_UDP_IPV4,
    udpPort: Number(values['udp-port'] ?? publicConfig.udpPort),
    mlab: values['accept-mlab'],
    allowVpn: values['allow-vpn'],
    controls:
      !values['no-control'] &&
      !values['phone-qualified-at'] &&
      !values['phone-started-at'],
    ...pairingSettings(values),
  };
  if (!settings.probeUrl || net.isIPv4(settings.udpHost ?? '') === false)
    throw new Error(
      'Set SKYMEASURE_PROBE_URL and SKYMEASURE_UDP_IPV4 in .env.skymeasure.local, or pass --probe-url and --udp-host.',
    );
  const durationMs = duration(values.duration);
  const uploadPauseMs = duration(values['upload-pause']);
  const phoneStartedAt = values['phone-started-at']
    ? clockTime(values['phone-started-at'])
    : null;
  const phoneAt = values['phone-qualified-at']
    ? clockTime(values['phone-qualified-at'])
    : phoneStartedAt === null
    ? null
    : phoneStartedAt + QUALIFICATION_MS;

  console.log('Checking network and tools...');
  const { problems, warnings, environment } = await preflight(settings);
  console.log(
    `  suite: ${SUITE.suiteVersion}, config ${SUITE.configVersion}; M-Lab ${
      SUITE.mlab.profile
    } (${
      settings.mlab
        ? 'authorized; count/spacing guarded, no byte cap'
        : 'not enabled; use --accept-mlab'
    })`,
  );
  console.log(`  bundled suite SHA-256: ${configHash(SUITE)}`);
  if (settings.mlab)
    console.log(
      `  NDT7 CLI: ${environment.versions.ndt7} (${environment.ndt7.versionSource})`,
    );
  for (const text of warnings) console.log(`  warning: ${text}`);
  for (const text of problems) console.log(`  problem: ${text}`);
  if (problems.length) {
    process.exitCode = 1;
    return console.log('Not started. Fix the problems above and try again.');
  }
  console.log(
    `  ok: ${environment.interface ?? 'local'}, AS${
      environment.asn ?? 'unknown'
    }, probe region ${environment.probeRegion}`,
  );
  if (values.check) return;

  const runId = `${new Date()
    .toISOString()
    .replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`;
  const directory = path.resolve(
    values.out ?? path.join(root, 'build/baseline', runId),
  );
  if (
    existsSync(path.join(directory, 'summary.json')) ||
    existsSync(path.join(directory, 'journal.jsonl'))
  )
    throw new Error(`Output already exists: ${directory}`);
  const now = Date.now();
  const paired =
    phoneAt === null
      ? undefined
      : pairedTimes(phoneAt, now, settings.pairedSuite);
  const validationMode = !paired
    ? 'standalone_full_suite'
    : paired.suite === 'full'
    ? 'paired_full_shared_load'
    : 'paired_light_only';
  const config = {
    collectionMode: 'linux_baseline',
    collectorVersion: VERSION,
    collectorPolicy: COLLECTOR_POLICY,
    flightPolicy: PAPER_TRIP_POLICY,
    measurementSuiteVersion: PAPER_REGISTRY.version,
    paperRegistry: PAPER_REGISTRY,
    tripId: `baseline-${runId}`,
    groundTest: true,
    validationMode,
    sharedLoad: validationMode === 'paired_full_shared_load',
    durationMs,
    uploadPauseMs,
    uploadSimulation: 'none_idle_uploads_not_reproduced',
    controls:
      settings.controls && !paired
        ? Object.keys(CONTROLS).filter(
            type => type !== 'control_gateway' || environment.gatewayAnswers,
          )
        : [],
    pairing: paired
      ? {
          phoneQualifiedAt:
            phoneStartedAt === null ? new Date(phoneAt).toISOString() : null,
          phoneStartedAt:
            phoneStartedAt === null
              ? null
              : new Date(phoneStartedAt).toISOString(),
          assumedPhoneQualifiedAt:
            phoneStartedAt === null ? null : new Date(phoneAt).toISOString(),
          anchorSource:
            phoneStartedAt === null
              ? 'supplied_qualification_time'
              : 'start_time_plus_assumed_60_seconds',
          ...paired,
        }
      : null,
    icmpHost: GOOGLE,
    tcpServerUrl: tcpTarget().url,
    tracerouteHost: GOOGLE,
    suiteConfig: resolveSuite({
      probeUrl: settings.probeUrl,
      udpHost: settings.udpHost,
      udpPort: settings.udpPort,
      probeRegion: environment.probeRegion ?? 'unconfirmed',
    }),
    configVersion: SUITE.configVersion,
    configHash: configHash(
      resolveSuite({
        probeUrl: settings.probeUrl,
        udpHost: settings.udpHost,
        udpPort: settings.udpPort,
        probeRegion: environment.probeRegion ?? 'unconfirmed',
      }),
    ),
    tracerouteMaxHops: tools.TRACE.maxHops,
    serverUrl: settings.probeUrl,
    udpHost: settings.udpHost,
    udpPort: settings.udpPort,
    probeRegion: environment.probeRegion,
  };
  const sourceFiles = [
    'run.mjs',
    'schedule.mjs',
    'mlab-ledger.mjs',
    'tools.mjs',
    'udp_burst.py',
    'summary.mjs',
    'compare.mjs',
    'results.mjs',
    'evidence.mjs',
    'verify.mjs',
  ]
    .map(name => `scripts/baseline/${name}`)
    .concat([
      'src/config/suite.json',
      'src/config/suiteConfig.ts',
      'src/config/suiteData.cjs',
      'src/trips/roundPlan.ts',
      'src/trips/model.ts',
      'src/trips/scheduler.ts',
      'src/measurements/paperSuite.ts',
      'src/measurements/statistics.ts',
      'src/measurements/diagnosticConfig.ts',
      'src/measurements/outcome.ts',
      'src/export/serialize.ts',
      'src/export/columnDictionary.cjs',
      'scripts/measurements/analyze.cjs',
      'scripts/measurements/dictionary.cjs',
      'scripts/measurements/columns.json',
    ]);
  const source = [];
  for (const name of sourceFiles)
    source.push({
      path: name,
      ...(await fingerprint(path.join(root, name))),
    });
  const commit = await tools.exec('git', ['rev-parse', 'HEAD'], {
    timeoutMs: 5000,
  });
  const dirty = await tools.exec(
    'git',
    [
      'status',
      '--porcelain',
      '--',
      'scripts/baseline',
      'src/trips',
      'src/config',
      'src/measurements',
      'src/export',
      'scripts/measurements',
    ],
    { timeoutMs: 5000 },
  );
  const output = await createOutput(directory, {
    runId,
    config,
    environment,
    warnings,
    provenance: {
      gitCommit: commit.code === 0 ? commit.stdout.trim() : null,
      worktreeDirty: dirty.code === 0 ? !!dirty.stdout.trim() : null,
      source,
    },
  });
  settings.gateway = environment.gateway;
  if (settings.mlab)
    settings.mlabLedger = createMlabLedger(
      path.join(root, 'build/private/baseline-mlab-ledger.json'),
    );
  const run = createRunner(settings, output, environment.versions);

  const helpers = [];
  helpers.push(
    process.platform === 'darwin'
      ? background('caffeinate', ['-i', '-w', String(process.pid)])
      : background('systemd-inhibit', [
          '--what=sleep:idle',
          '--who=skymeasure-baseline',
          '--why=Network baseline',
          'sleep',
          String(Math.ceil(durationMs / 1000) + 600),
        ]),
  );
  if (values.pcap) {
    // Includes other traffic matching this protocol filter, notably all ICMP.
    // Keep captures private and use a researcher-controlled reference computer.
    const capture = background('tcpdump', [
      '-i',
      environment.interface ?? 'any',
      '-s',
      '200',
      '-U',
      '-w',
      path.join(directory, 'probes.pcap'),
      `icmp or (udp and host ${settings.udpHost}) or (udp and dst portrange 33434-33534)`,
    ]);
    helpers.push(capture);
    await realClock.wait(1500);
    if (capture.state.failed)
      console.log(
        '  warning: tcpdump could not start (run with sudo). Continuing without a capture.',
      );
  }

  const stop = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM'])
    process.once(name, () => {
      console.log('\nStopping and saving...');
      stop.abort();
    });
  console.log(
    `Running for ${values.duration}${
      paired ? ', paired with the phone' : ''
    }. Output: ${directory}`,
  );
  if (config.sharedLoad)
    console.log(
      'Full paired suite: both devices share load. Overlapping tests are retained and labelled; they are not independent capacity or packet-accuracy checks.',
    );
  const describe = m =>
    m.success
      ? m.value == null
        ? 'completed; no scalar value'
        : `${m.value.toFixed(m.unit === 'hops' ? 0 : 1)} ${m.unit}`
      : `failed (${m.errorType})`;
  let trip, runError;
  try {
    trip = await runSchedule(
      {
        clock: realClock,
        run,
        mlabAdmission: settings.mlabLedger?.admission,
        identity: async ({ timeoutMs, signal }) => {
          const { value } = await tools.fetchContext(settings.probeUrl, {
            timeoutMs,
            signal,
          });
          await output.event('baseline_identity', {
            received: !!value,
            asn: value?.asn ?? null,
          });
          if (value) await output.setContext(value);
          return !!value;
        },
        sink: {
          openSegment: output.openSegment,
          closeSegment: output.closeSegment,
          event: async (kind, details) => {
            if (kind === 'upload_pause')
              console.log(
                `${new Date().toLocaleTimeString()}  upload gap  ${(
                  details.durationMs / 1000
                ).toFixed(1)} s`,
              );
            await output.event(kind, details);
          },
          save: async (m, isControl) => {
            console.log(
              `${new Date().toLocaleTimeString()}  ${m.type.padEnd(
                14,
              )} ${describe(m)}`,
            );
            await output.save(m, isControl);
          },
        },
      },
      {
        durationMs,
        uploadPauseMs,
        mlab: settings.mlab,
        suiteConfig: config.suiteConfig,
        tripId: config.tripId,
        controls: config.controls,
        paired,
        signal: stop.signal,
      },
    );
  } catch (error) {
    runError = error;
  } finally {
    // Stop capture before hashing files; otherwise a valid-looking manifest could cover a changing pcap.
    for (const helper of helpers) await helper.stop();
  }
  const summary = await output.finish(
    trip ?? { startedAt: now, endedAt: Date.now(), reason: 'baseline_error' },
    { error: runError, helpers: helpers.map(helper => helper.state) },
  );
  console.log(
    `Finished (${summary.reason}). Report: ${path.join(
      directory,
      'report.md',
    )}`,
  );
  if (runError) throw runError;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
