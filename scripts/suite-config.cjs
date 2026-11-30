const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
  const { SUITE, configHash, validateSuite } = await import(
    pathToFileURL(path.resolve('src/config/suiteConfig.ts')).href
  );
  validateSuite(SUITE);
  if (!process.argv.includes('--docs')) {
    console.log(
      JSON.stringify({
        suiteVersion: SUITE.suiteVersion,
        configVersion: SUITE.configVersion,
        configHash: configHash(SUITE),
        mlabProfile: SUITE.mlab.profile,
      }),
    );
    return;
  }
  function rule(key) {
    const exact = {
      configVersion: 'Integer 1–100,000',
      'round.intervalMs': '300,000–3,600,000 ms',
      'round.maxLatenessMs': '0–90,000 ms',
      'storage.chunkMs': '300,000–3,600,000 ms; independent of round labels',
      'light.intervalMs': '15,000–3,600,000 ms',
      'light.icmpCount': '1–20 probes',
      'light.udpCount': '1–20 probes; existing CPSUDP1 sequence contract',
      'light.udpBytes':
        'Exactly 128 bytes; existing bounded CPSUDP1 server protocol',
      'light.sampleSpacingMs': '100–2,000 ms',
      'light.control.offsetMs': '0 through round end minus 30,000 ms',
      'resolver.timeoutMs': '1,000–30,000 ms',
      'resolver.limitBytes': '1–65,536 bytes',
      'resolver.offsetMs': 'Nonnegative; timeout must fit before round end',
      'traceroute.maxHops': '1–30 hops',
      'traceroute.probesPerHop': '1–3',
      'traceroute.probeBytes': '32–128 bytes',
      'traceroute.perProbeTimeoutMs': '100–3,000 ms',
      'traceroute.deadlineMs': '1,000–90,000 ms',
      'cdn.timeoutMs': '1,000–90,000 ms',
      'cdn.limitBytes': '1–1,048,576 bytes',
      'cdn.content.bytes': 'Positive; no larger than CDN limit',
      'cdn.content.sha256': '64 lowercase hexadecimal characters',
      'mlab.profile':
        'hourly by default; spread4 fallback; hourly consent required',
      'mlab.orphanAfterMs':
        '120,000–600,000 ms; pending status expires, frequency slot remains',
      'mlab.maxDirectionStartsPer24h':
        '2–36 conservative direction reservations',
      'mlab.window.startOffsetMs': 'Within the round',
      'mlab.window.endOffsetMs': 'At least 1,000 ms after start; within round',
      'mlab.window.launchJitterMs': '0–15,000 ms, inside window',
      'mlab.window.watchdogMs': '1,000–60,000 ms',
      'mlab.window.cleanupGuardMs':
        '2,000–15,000 ms; watchdog + jitter + cleanup must fit',
      'collector.heavySpacingMs': '30,000–300,000 ms',
      'collector.toleranceMs': '0–2,000 ms',
      'collector.gapMs': '60,000–600,000 ms',
      'collector.timingGapToleranceMs': '0–10,000 ms',
      'collector.identityTimeoutMs': '1,000–30,000 ms',
      'collector.identityRetryMs': '5,000–60,000 ms',
      'collector.identityRefreshMs': '30,000–300,000 ms',
      'collector.identityFreshMs': 'Refresh + timeout through 600,000 ms',
      'collector.uploadPauseMs': '1,000–60,000 ms; historical policies only',
      'collector.boundaryGraceMs':
        '0–10,000 ms; historical cancellation policies only',
      'upload.minimumIdleMs': '10,000–60,000 ms',
      'upload.maxStepMs': '1,000–15,000 ms; real headroom also bounds requests',
      'upload.guardMs': '2,000–10,000 ms',
      'upload.maxRecords': '1–200',
      'upload.decodedTargetBytes':
        '1,024–524,288 bytes; single large records remain intact',
      'allowances.cdnBytes': '1–62,914,560 application bytes',
      'allowances.diagnosticBytes': '1–20,971,520 application bytes',
      'allowances.liveUploadBytes': '1–20,971,520 application bytes',
      'allowances.batteryFloorPercent': '15–50 percent',
      'allowances.maximumTripMs': '300,000–86,400,000 ms',
    };
    if (exact[key]) return exact[key];
    if (key.includes('.deadlineMs.'))
      return '3,000–60,000 ms; whole ordinary attempt bound';
    if (key.includes('.offsetsMs.'))
      return 'Nonnegative; less than light interval';
    if (key.endsWith('.initialSpacingRounds')) return '1 through everyRounds; gap from first to second opportunity, then everyRounds';
    if (key.endsWith('.initialMinSpacingMs')) return key.includes('.spread4.') ? 'At least 21,300,000 ms; no early exception' : 'At least 1,800,000 ms; same-trip second-pair exception only';
    if (key.endsWith('.everyRounds')) return '1–96 rounds';
    if (key.endsWith('.maxRunsPer24h'))
      return key.includes('.spread4.')
        ? '1–4 pair reservations'
        : '1–16 pair reservations';
    if (key.endsWith('.minSpacingMs'))
      return key.includes('.spread4.')
        ? '21,300,000–86,400,000 ms'
        : '3,300,000–86,400,000 ms';
    if (key.endsWith('.spacingMs'))
      return 'At least 30,000 ms; at most round interval';
    if (key.endsWith('.firstOffsetMs'))
      return 'Nonnegative; all target offsets plus timeout must fit inside round';
    if (key.endsWith('.tcpPort')) return '1–65,535';
    if (key.endsWith('.id'))
      return 'Lowercase identifier, 1–50 characters, unique within target family';
    if (key.endsWith('.label')) return 'Nonempty text, at most 100 characters';
    if (key.endsWith('.url'))
      return 'Credential-free HTTPS, no fragment; no more than ten targets';
    if (
      key.endsWith('.host') ||
      key.endsWith('Host') ||
      key.endsWith('.domain')
    )
      return 'Hostname / literal address syntax, at most 253 characters';
    if (key.endsWith('.protocol'))
      return 'udp or icmp; per-target value takes precedence';
    if (key.endsWith('.mode')) return 'literal or hostname';
    return 'Nonempty version text, at most 100 characters';
  }
  const rows = [];
  function walk(value, key = '') {
    if (value && typeof value === 'object')
      for (const [name, item] of Object.entries(value))
        walk(item, key ? `${key}.${name}` : name);
    else
      rows.push(`| \`${key}\` | \`${JSON.stringify(value)}\` | ${rule(key)} |`);
  }
  walk(SUITE);
  const body = `# Suite configuration\n\nGenerated by \`npm run suite:docs\` from \`src/config/suite.json\`. Edit the JSON and rebuild; no remote configuration endpoint is enabled.\n\nThe phone, Android registry asset and Mac reference use one validated source. Environment-specific probe URL, UDP endpoint and probe region are resolved before the full snapshot is hashed. Each new trip freezes that snapshot, config version and canonical SHA-256. Array order matters; object-key order does not. Historical snapshots are never rewritten.\n\n## Bounds and policy\n\n- Rounds and closed chunks: 5–60 minutes, independently configured. Light interval: at least 15 seconds. Heavy spacing: at least 30 seconds. At most ten targets per family, thirty hops and three probes per hop. Nominal job offset plus timeout must fit the round; this does not prove worst-case workload schedulability.\n- CDN limit: at most 1 MiB; content byte length and SHA-256 must match the object. CDN targets require credential-free HTTPS. Traceroute protocol is UDP or ICMP per target; never silently change it on failure.\n- M-Lab defaults to opportunities near minutes 13 and 43, then hourly after the second pair (rounds 0, 2, 6, 10...). Up to sixteen pairs per rolling day apply. A 30-minute minimum applies only to the second pair linked to that trip's recorded first pair; other starts retain a 55-minute minimum across trips. Spread4 remains a six-hour/four-pair fallback. New trips require the hourly disclosure. No byte cap, estimated reservation, predictor or byte-based refusal applies. Observed application payload is reported separately; unknown usage stays unknown. The 36-direction guard is local, not a claim about the shared public-IP platform quota.\n- M-Lab window: +12:30 to +14:00 in the first and each designated round. Admission is recorded before pre-window guards. Only admitted windows suppress light opportunities; the full window is held even after early completion. Launch jitter is 0–15 seconds inside the window, with a sixty-second watchdog and ten-second cleanup allowance. Cooldown can defer launch inside the same window only when the full watchdog and cleanup still fit; admission does not reserve a test or bypass the native dispatch check.\n- Guard bounds use full ordinary attempt deadlines, not typical durations. Default exclusions are two ICMP bursts, one UDP burst and two TCP attempts, including pre-window guards. These are planned opportunities, not packet counts. Late cleanup and clock/process gaps remain explicit.\n- Live upload steps: at least ten seconds available, at most fifteen seconds per request, and a two-second guard before measurement work. Maximum 200 records and 512 KiB decoded target; a single large raw record stays intact. Closed chunks upload through resumable steps with native cancellation completion. Tail periods still contain minute probes.\n- Per-trip CDN/diagnostic/live-upload allowances are independently bounded at 60/20/20 MiB. Battery protection cannot be configured below 15%; trip ceiling cannot exceed twenty-four hours. Headers, retransmissions and post-trip traffic are outside these application payload allowances. M-Lab has shared frequency history across trips and no byte allowance.\n- Bad bundled configuration fails suite checks/build. The optional-candidate loader rejects invalid values, reports the reason and uses the validated bundle; it does not fetch anything.\n\n## All bundled defaults\n\n| Key | Default | Validation / meaning |\n| --- | --- | --- |\n${rows.join(
    '\n',
  )}\n\n## Reproduction\n\nRun \`npm run suite:check\`, \`npm run suite:docs\`, and \`npm run android:pilot\`. The pilot builder checks the complete generated registry, suite and hash inside the APK. Changing URLs or content requires matching size/hash updates and validation. Never put secrets in suite JSON: snapshots are research evidence.\n`;
  fs.writeFileSync('docs/skymeasure/suite-config.md', body);
})();
