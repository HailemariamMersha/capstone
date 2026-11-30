const { uploadReport } = require('../scripts/measurements/upload-report.cjs');
test('upload timing groups reconciled segments, deduplicates requests and retains unknown dispatches without invented durations', () => {
  const entry = {
    localRequestId: 'r1',
    sessionId: 's',
    stage: 'records',
    status: 200,
    durationMs: 0,
    serverTiming: 'auth;dur=0, db;dur=2, headers;dur=3',
  };
  const report = uploadReport({
    journal: [
      entry,
      { ...entry },
      {
        localRequestId: 'r2',
        sessionId: 's',
        stage: 'complete',
        status: 200,
        durationMs: 8,
      },
      { localRequestId: 'orphan', stage: 'records', uncertain: true },
    ],
  });
  expect(report.requestCount).toBe(3);
  expect(report.requestDurationMs).toEqual({ count: 2, median: 4, worst: 8 });
  expect(report.serverPhasesMs.auth).toEqual({ count: 1, median: 0, worst: 0 });
  expect(report.closedSegmentActiveRequestMs).toEqual({
    count: 1,
    median: 8,
    worst: 8,
  });
  expect(report.dispatchedUnknown).toBe(1);
  expect(JSON.stringify(report)).not.toContain('r1');
});
