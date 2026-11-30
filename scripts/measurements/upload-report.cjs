/* Bounded operational evidence only; never copy request bodies or credentials. */
const fs = require('node:fs');
const path = require('node:path');
const median = values => {
  const sorted = values
    .filter(n => typeof n === 'number' && Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  return (
    (sorted[Math.floor((sorted.length - 1) / 2)] +
      sorted[Math.floor(sorted.length / 2)]) /
    2
  );
};
const stats = values => {
  const valid = values.filter(
    n => typeof n === 'number' && Number.isFinite(n) && n >= 0,
  );
  return {
    count: valid.length,
    median: median(valid),
    worst: valid.length ? Math.max(...valid) : null,
  };
};
function uploadReport(data) {
  const events = Array.isArray(data)
    ? data
    : [
        ...(data.events ?? []),
        ...(data.segments ?? []).flatMap(s => s.events ?? []),
        ...(data.journal ?? []),
      ];
  const entries = events
    .filter(e => !e.kind || e.kind === 'collector_upload_request')
    .map(e => (e.kind ? e.details : e))
    .filter(e => e && typeof e.stage === 'string');
  const unique = new Map();
  for (const e of entries)
    unique.set(e.localRequestId ?? e.requestId ?? Symbol(), e);
  const rows = [...unique.values()],
    phases = {},
    stages = {},
    segments = {};
  for (const e of rows) {
    (stages[e.stage ?? 'unknown'] ??= []).push(e.durationMs);
    for (const part of String(e.serverTiming ?? '').split(',')) {
      const match = /^\s*([a-zA-Z0-9_-]+);dur=([0-9.]+)\s*$/.exec(part);
      if (match && Number.isFinite(Number(match[2])))
        (phases[match[1]] ??= []).push(Number(match[2]));
    }
    if (
      e.sessionId &&
      typeof e.durationMs === 'number' &&
      Number.isFinite(e.durationMs) &&
      e.durationMs >= 0
    ) {
      const segment = (segments[e.sessionId] ??= {
        activeRequestMs: 0,
        requests: 0,
        complete: false,
      });
      segment.activeRequestMs += e.durationMs;
      segment.requests++;
      if (e.stage === 'complete' && e.status >= 200 && e.status < 300)
        segment.complete = true;
    }
  }
  const complete = Object.values(segments).filter(s => s.complete);
  return {
    requestCount: rows.length,
    requestDurationMs: stats(rows.map(e => e.durationMs)),
    serverPhasesMs: Object.fromEntries(
      Object.entries(phases).map(([k, v]) => [k, stats(v)]),
    ),
    stagesMs: Object.fromEntries(
      Object.entries(stages).map(([k, v]) => [k, stats(v)]),
    ),
    dispatchedUnknown: rows.filter(e => e.uncertain === true).length,
    retryResponses: rows.filter(e => e.status === 429 || e.status === 503)
      .length,
    completeSegments: complete.length,
    closedSegmentActiveRequestMs: stats(complete.map(s => s.activeRequestMs)),
    limitations: [
      'Recorded request durations, not a synthetic throughput or elapsed drain benchmark.',
      'Per-segment totals require a recorded sessionId and successful completion; historical journals without IDs are not guessed.',
      'Segment totals include retries but exclude trip-level requests, local scheduling waits and separately initiated authentication traffic.',
      'Server phase headers can overlap; do not sum headers/auth/db/body as disjoint durations.',
      'Different datasets/conditions cannot establish causal speedup. A matched deployed before/after replay and locked-phone final-receipt check remain required.',
    ],
  };
}
module.exports = { uploadReport };
if (require.main === module) {
  const args = process.argv.slice(2),
    argument = key => args[args.indexOf(key) + 1];
  if (!args.includes('--input') || !args.includes('--out'))
    throw new Error(
      'Usage: npm run uploads:report -- --input <export-or-journal.json> --out <new-directory> [--before <baseline.json>]',
    );
  const output = path.resolve(argument('--out'));
  if (fs.existsSync(output))
    throw new Error(
      'Choose a new output directory; existing evidence is not overwritten',
    );
  const read = file => uploadReport(JSON.parse(fs.readFileSync(file, 'utf8')));
  const after = read(argument('--input')),
    before = args.includes('--before') ? read(argument('--before')) : null;
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  const result = { after, before };
  fs.writeFileSync(
    path.join(output, 'upload-report.json'),
    JSON.stringify(result, null, 2) + '\n',
    { mode: 0o600 },
  );
  const table = report =>
    Object.entries(report.serverPhasesMs)
      .map(
        ([key, value]) =>
          `| ${key} | ${value.count} | ${value.median} | ${value.worst} |`,
      )
      .join('\n');
  fs.writeFileSync(
    path.join(output, 'report.md'),
    `# Upload timing evidence\n\n${
      before
        ? `Before: ${before.requestCount} recorded requests. Median request ${before.requestDurationMs.median} ms.\n\n`
        : ''
    }After: ${after.requestCount} recorded requests. Median request ${
      after.requestDurationMs.median
    } ms; worst ${
      after.requestDurationMs.worst
    } ms.\n\n| Server phase | Observations | Median ms | Worst ms |\n| --- | --- | --- | --- |\n${table(
      after,
    )}\n\n${after.limitations.map(x => '- ' + x).join('\n')}\n`,
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      output,
      requests: after.requestCount,
      medianRequestMs: after.requestDurationMs.median,
    }),
  );
}
