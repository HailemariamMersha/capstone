import { csvCell, measurementCsv } from '../src/export/serialize';
import { scheduleWindows } from '../src/export/windows';
test('CSV escapes multiline text, quotes and spreadsheet formulas', () => {
  expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  expect(csvCell('=1+1')).toBe('"\'=1+1"');
  expect(csvCell(null)).toBe('""');
  expect(csvCell(-3)).toBe('"-3"');
  expect(csvCell('-3+1')).toBe('"\'-3+1"');
  const csv = measurementCsv([
    { id: 'm', success: false, errorMessage: 'offline' },
  ]);
  expect(csv).toContain('"false"');
  expect(csv).toContain('"offline"');
  expect(csv.endsWith('\r\n')).toBe(true);
});

test('window lifecycle joins survive unordered exports, preserve undecided/null and never fabricate packet rows', () => {
  const w = {
    id: 'r:0:mlab',
    startAt: 750000,
    endAt: 840000,
    admitted: true,
    excluded: { icmp_burst: 2, udp_echo: 1, tcp_connect: 2 },
  };
  const events = [
    {
      kind: 'round_window_released',
      details: {
        ...w,
        roundId: 'r:0',
        startedAt: 750050,
        releasedAt: 840100,
        finished: true,
      },
    },
    {
      kind: 'round_window_admission',
      details: { roundId: 'r:0', profile: 'spread4', window: w },
    },
    {
      kind: 'round_plan',
      details: {
        roundId: 'r:0',
        profile: 'spread4',
        window: { ...w, admitted: null, excluded: {} },
      },
    },
  ];
  expect(scheduleWindows(events)).toMatchObject([
    {
      windowId: w.id,
      status: 'released',
      actualReleaseAt: '1970-01-01T00:14:00.100Z',
      excludedIcmpBursts: 2,
      excludedUdpBursts: 1,
      profile: 'spread4',
    },
  ]);
  expect(scheduleWindows(events.slice(-1))[0].excludedIcmpBursts).toBeNull();
  const output = sessionExportFiles({
    session: { id: 's' },
    measurements: [],
    snapshots: [],
    events,
  });
  expect(output.find(f => f.name === 'schedule-windows.csv').content).toContain(
    'planned_opportunities_not_packets',
  );
});

// Parse RFC 4180 independently of the exporter, including quoted multiline cells.
function parseCsv(text) {
  const records = [];
  let record = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === ',') {
      record.push(cell);
      cell = '';
    } else if (!quoted && c === '\r' && text[i + 1] === '\n') {
      record.push(cell);
      records.push(record);
      record = [];
      cell = '';
      i++;
    } else cell += c;
  }
  const headers = records.shift();
  return records.map(values => {
    expect(values).toHaveLength(headers.length);
    return Object.fromEntries(headers.map((h, i) => [h, values[i]]));
  });
}
const { sessionExportFiles } = require('../src/export/serialize');
test('exports separate samples including failures, baseline and every hop without inventing values', () => {
  const data = {
    session: { id: 's', config: { maxDurationMs: 60000 } },
    events: [
      {
        id: 'e',
        kind: 'session_ended',
        details: { reason: 'Stopped by user.' },
      },
    ],
    snapshots: [{ id: 'n', type: 'wifi', isCharging: false }],
    measurements: [
      {
        id: 'icmp',
        sessionId: 's',
        type: 'icmp_burst',
        networkSnapshot: { id: 'n', type: 'wifi' },
        unknownFutureField: { retained: true },
        details: {
          samples: [
            {
              sequence: 0,
              rttMs: 0,
              ttl: 52,
              errorType: null,
              raw: {
                library: 'ping-react-native',
                version: '2.1.1',
                request: { ttl: 54 },
                callbacks: [{ value: { rawStdout: 'line,"quoted"\nnext\n' } }],
              },
            },
            { sequence: 1, rttMs: null, errorType: 'timeout' },
          ],
          summary: { replies: 1 },
        },
      },
      {
        id: 'trace',
        sessionId: 's',
        type: 'traceroute',
        route: {
          library: 'icmpenguin',
          version: '1.0.0-rc.3',
          samples: [
            {
              hop: 1,
              sequence: 0,
              kind: 'host_unreachable',
              rttMs: 9,
              icmpType: null,
              icmpCode: null,
              rawResult: { variant: 'HostUnreachable', elapsedUsec: 9000 },
            },
            { hop: 2, sequence: 1, kind: 'timeout', rttMs: null },
          ],
        },
      },
      {
        id: 'load',
        type: 'loaded_download',
        details: {
          samples: [{ sequence: 0, rttMs: 30 }],
          baselineSamples: [{ sequence: 0, rttMs: 10 }],
        },
      },
    ],
  };
  const files = Object.fromEntries(
    sessionExportFiles(data).map(f => [f.name, f.content]),
  );
  expect(JSON.parse(files['session.json'])).toEqual({
    ...data,
    exportFormatVersion: 4,
  });
  const samples = parseCsv(files['samples.csv']);
  expect(samples).toHaveLength(6);
  expect(samples[0]).toMatchObject({
    rttMs: '0',
    replyTtl: '52',
    probeTtl: '54',
    networkType: 'wifi',
  });
  expect(JSON.parse(samples[0].rawSampleJson)).toEqual(
    data.measurements[0].details.samples[0],
  );
  expect(samples[1]).toMatchObject({
    rttMs: '',
    errorType: 'timeout',
    libraryVersion: '',
  });
  expect(samples[2]).toMatchObject({
    probeTtl: '1',
    replyTtl: '',
    icmpType: '',
    icmpCode: '',
    nativeVariant: 'HostUnreachable',
    elapsedUsec: '9000',
  });
  expect(samples[5].sampleGroup).toBe('baseline');
  expect(
    JSON.parse(parseCsv(files['measurements.csv'])[0].rawRecordJson),
  ).toEqual(data.measurements[0]);
  expect(parseCsv(files['events.csv'])[0].details).toContain(
    'Stopped by user.',
  );
  expect(parseCsv(files['network-context.csv'])[0].isCharging).toBe('false');
});
test('empty sessions export headers and legacy results remain unchanged in JSON', () => {
  const files = sessionExportFiles({
    session: { id: 'empty' },
    measurements: [],
    events: [],
    snapshots: [],
  });
  expect(parseCsv(files.find(f => f.name === 'samples.csv').content)).toEqual(
    [],
  );
  expect(files).toHaveLength(11);
});

test('library CSVs omit custom-only fields while JSON retains historical native evidence', () => {
  const packet = {
    runId: 'trace-0',
    outcome: 'icmp_error',
    ipVersion: 4,
    probeTtl: 1,
    sendMonotonicNs: '12345678901234567',
    sendBufferHex: 'abcd',
    response: {
      icmpType: 11,
      icmpCode: 0,
      replyTtl: 64,
      responderAddress: '192.0.2.1',
      receivedHex: 'abcd',
      receivedScope: 'error_queue_original_payload',
      extendedError: { errno: 113, origin: 2, info: 0, data: 0 },
      kernelReceiveRealtimeNs: '1723456789012345678',
      ancillary: [{ level: 0, type: 11, dataHex: 'ff00' }],
    },
    observations: [{ matched: true, futureField: 'retained' }],
  };
  const files = Object.fromEntries(
    sessionExportFiles({
      session: { id: 's' },
      measurements: [
        {
          id: 'trace',
          sessionId: 's',
          type: 'traceroute',
          route: { samples: [{ hop: 1, sequence: 0, packet }] },
        },
        {
          id: 'tcp',
          sessionId: 's',
          type: 'tcp_connect',
          packet: {
            outcome: 'connected',
            tcpInfoAfter: {
              tcpi_rtt: 15,
              tcpi_total_retrans: 0,
              structHex: '0000',
            },
          },
          details: { samples: [{ sequence: 0 }] },
        },
        { id: 'legacy', type: 'icmp_rtt', value: 42 },
      ],
    }).map(f => [f.name, f.content]),
  );
  const rows = parseCsv(files['samples.csv']);
  expect(rows[0]).toMatchObject({
    icmpType: '11',
    icmpCode: '0',
    replyTtl: '64',
    probeTtl: '1',
    receivedHex: 'abcd',
  });
  expect(JSON.parse(rows[0].packetRawJson)).toEqual(packet);
  for (const name of ['measurements.csv', 'samples.csv']) {
    const header = files[name].split('\r\n')[0];
    for (const removed of [
      'sendMonotonicNs',
      'receiveMonotonicNs',
      'kernelReceiveRealtimeNs',
      'sentSocketBytes',
      'sendBufferScope',
      'sendBufferHex',
      'socketErrno',
      'errorOrigin',
      'errorData',
      'recvmsgFlags',
      'tcpKernelRttUs',
      'tcpRttVarianceUs',
      'tcpTotalRetransmissions',
      'tcpCongestionWindowSegments',
    ]) {
      expect(header).not.toContain('"' + removed + '"');
    }
  }
  expect(
    JSON.parse(rows[1].packetRawJson).tcpInfoAfter.tcpi_total_retrans,
  ).toBe(0);
  const lines = files['packets.jsonl'].trim().split('\n').map(JSON.parse);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toEqual({
    sessionId: 's',
    measurementId: 'trace',
    measurementType: 'traceroute',
    sequence: 0,
    hop: 1,
    packet,
  });
});

test('library JSONL preserves callbacks and unavailable fields from individual burst samples', () => {
  const callback = {
    observedAt: '2026-10-08T00:00:00Z',
    elapsedMs: 5,
    value: { result: { rawResult: { dataBase64: 'AAE=' } } },
  };
  const files = Object.fromEntries(
    sessionExportFiles({
      session: { id: 's' },
      measurements: [
        {
          id: 'm',
          sessionId: 's',
          type: 'icmp_burst',
          details: {
            samples: [
              {
                sequence: 0,
                raw: {
                  library: 'icmpenguin',
                  version: '1.0.0-rc.3',
                  request: { host: '127.0.0.1' },
                  callbacks: [callback],
                  unavailable: ['kernelTimestamp'],
                  droppedCallbacks: 2,
                },
              },
            ],
          },
        },
      ],
    }).map(f => [f.name, f.content]),
  );
  const rows = files['library-callbacks.jsonl']
    .trim()
    .split('\n')
    .map(JSON.parse);
  expect(rows[0]).toMatchObject({
    sequence: 0,
    kind: 'library_request',
    droppedCallbacks: 2,
    unavailable: ['kernelTimestamp'],
  });
  expect(rows[1]).toMatchObject({ kind: 'library_callback', ...callback });
});
