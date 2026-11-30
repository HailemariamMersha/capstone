import { createAccountSync } from '../src/sync/accountSync';
import {
  acquireActivity,
  acquireMeasurementActivity,
  currentActivity,
} from '../src/services/activityGate';
const session = {
  id: 's',
  ownerId: 'a',
  uploadStatus: 'Saved locally',
  state: 'completed',
  config: {},
  measurementCount: 1,
};
const record = { type: 'session', id: 's', version: 2, payload: session };
function fixture() {
  const store: any = {
    initialize: jest.fn(),
    uploadReady: jest.fn().mockResolvedValue(true),
    uploadBatchLimit: jest.fn().mockResolvedValue(50),
    reduceUploadBatchLimit: jest.fn(),
    deferUpload: jest.fn(),
    requeueSync: jest.fn(),
    hasActiveSession: jest.fn().mockResolvedValue(false),
    accountSessions: jest.fn().mockResolvedValue([session]),
    sessionManifest: jest.fn().mockResolvedValue([record]),
    getSyncBatch: jest
      .fn()
      .mockResolvedValueOnce({ records: [record] })
      .mockResolvedValue({ records: [] }),
    setUploadStatus: jest.fn(),
    failSync: jest.fn(),
    acknowledgeSync: jest.fn(),
  };
  const request: any = jest
    .fn()
    .mockImplementation(async (path: string) =>
      path.endsWith('/records')
        ? { acknowledged: [record] }
        : path.endsWith('/complete')
        ? { complete: true }
        : {},
    );
  const deps = {
    store,
    request,
    identity: jest.fn().mockResolvedValue({ owner: 'a', mobileUploads: false }),
    network: jest.fn().mockResolvedValue({ connected: true, wifi: true }),
    now: () => 0,
  };
  return { ...deps, run: createAccountSync(deps) };
}
test('manifests precede bounded owned batches, exact acknowledgements precede completion', async () => {
  const f = fixture();
  await f.run();
  expect(f.store.initialize).toHaveBeenCalledWith(false);
  expect(f.store.getSyncBatch).toHaveBeenCalledWith(50, 'a', 's');
  expect(f.request.mock.calls.map((c: any[]) => c[0])).toEqual([
    '/sessions/s/manifest',
    '/sessions/s/records',
    '/sessions/s/complete',
  ]);
  expect(f.request.mock.calls[0][1].session.ownerId).toBeUndefined();
  expect(f.store.acknowledgeSync).toHaveBeenCalledTimes(1);
  expect(f.store.setUploadStatus).toHaveBeenLastCalledWith(
    'a',
    's',
    'Uploaded',
  );
  expect(currentActivity()).toBeNull();
});
test('collection and persisted active sessions prevent even credential/network requests', async () => {
  const f = fixture();
  const release = acquireActivity('measurement');
  await f.run();
  release();
  expect(f.identity).not.toHaveBeenCalled();
  f.store.hasActiveSession.mockResolvedValue(true);
  await f.run();
  expect(f.identity).not.toHaveBeenCalled();
  expect(f.request).not.toHaveBeenCalled();
});
test('Wi-Fi preference defers mobile network upload and preserves pending records', async () => {
  const f = fixture();
  f.network.mockResolvedValue({ connected: true, wifi: false });
  await f.run();
  expect(f.request).not.toHaveBeenCalled();
  expect(f.store.setUploadStatus).toHaveBeenCalledWith(
    'a',
    's',
    'Waiting for connection',
  );
  expect(f.store.acknowledgeSync).not.toHaveBeenCalled();
});
test('signed-out users cannot upload; incomplete acknowledgement remains retryable', async () => {
  const f = fixture();
  f.identity.mockResolvedValueOnce(null);
  await f.run();
  expect(f.request).not.toHaveBeenCalled();
  f.request.mockResolvedValue({ acknowledged: [] });
  await f.run();
  expect(f.store.acknowledgeSync).not.toHaveBeenCalled();
  expect(f.store.failSync).toHaveBeenCalled();
  expect(f.store.setUploadStatus).not.toHaveBeenCalledWith(
    'a',
    's',
    'Uploaded',
  );
});
test('duplicate concurrent triggers are coalesced', async () => {
  const f = fixture();
  await Promise.all([f.run(), f.run(), f.run()]);
  expect(f.identity).toHaveBeenCalledTimes(1);
});

test('persisted backoff skips uploads and server reconciliation requeues only owned manifest records', async () => {
  const f = fixture();
  f.store.uploadReady.mockResolvedValueOnce(false);
  await f.run();
  expect(f.request).not.toHaveBeenCalled();
  f.request.mockImplementation(async (path: string) =>
    path.endsWith('/records')
      ? { acknowledged: [record] }
      : path.endsWith('/complete')
      ? {
          complete: false,
          missing: [
            record,
            { type: 'session', id: 'someone-else', version: 1 },
          ],
        }
      : {},
  );
  await f.run();
  expect(f.store.requeueSync).toHaveBeenCalledWith([record]);
  expect(f.store.setUploadStatus).toHaveBeenLastCalledWith(
    'a',
    's',
    'Saved locally',
  );
});

test('Start aborts an upload without failing or acknowledging pending evidence', async () => {
  const f = fixture();
  let started!: () => void;
  const ready = new Promise<void>(resolve => {
    started = resolve;
  });
  f.request.mockImplementation(
    (
      _path: string,
      _body: unknown,
      _owner: string,
      _method: string,
      signal: AbortSignal,
    ) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('cancelled')));
        started();
      }),
  );
  const uploading = f.run();
  await ready;
  const release = await acquireMeasurementActivity();
  await uploading;
  expect(currentActivity()).toBe('measurement');
  expect(f.store.failSync).not.toHaveBeenCalled();
  expect(f.store.deferUpload).not.toHaveBeenCalled();
  expect(f.store.acknowledgeSync).not.toHaveBeenCalled();
  release();
});
test('a late response is durably acknowledged before handing collection the lease', async () => {
  const f = fixture();
  let respond!: (value: unknown) => void;
  let arrived!: () => void;
  const ready = new Promise<void>(resolve => {
    arrived = resolve;
  });
  f.request.mockImplementation(async (path: string) => {
    if (path.endsWith('/records'))
      return new Promise(resolve => {
        respond = resolve;
        arrived();
      });
    return {};
  });
  const uploading = f.run();
  await ready;
  const start = acquireMeasurementActivity();
  expect(currentActivity()).toBe('sync');
  respond({ acknowledged: [record] });
  const release = await start;
  await uploading;
  expect(f.store.acknowledgeSync).toHaveBeenCalledWith([
    expect.objectContaining({ id: 's', version: 2 }),
  ]);
  expect(f.request.mock.calls.map((c: any[]) => c[0])).not.toContain(
    '/sessions/s/complete',
  );
  expect(f.store.failSync).not.toHaveBeenCalled();
  release();
});
test.each(['manifest', 'records', 'complete'])(
  'timeouts at %s preserve records and tune only record batches',
  async stage => {
    const f = fixture();
    const ordinary = f.request.getMockImplementation()!;
    f.request.mockImplementation((path: string, ...args: any[]) => {
      if (path.endsWith('/' + stage))
        throw Object.assign(new Error('timeout'), { code: 'REQUEST_TIMEOUT' });
      return ordinary(path, ...args);
    });
    await f.run();
    expect(f.store.reduceUploadBatchLimit).toHaveBeenCalledTimes(
      stage === 'records' ? 1 : 0,
    );
    expect(f.store.deferUpload).toHaveBeenCalledWith('a', 's', false, {
      stage,
      code: 'REQUEST_TIMEOUT',
      status: null,
    });
    if (stage === 'complete')
      expect(f.store.failSync).toHaveBeenCalledWith([], expect.any(String));
  },
);
test('subsequent retries use the persisted smaller batch size', async () => {
  const f = fixture();
  f.store.uploadBatchLimit.mockResolvedValue(12);
  await f.run();
  expect(f.store.getSyncBatch).toHaveBeenCalledWith(12, 'a', 's');
});

test('cancelled trip registration settles quietly and releases the upload gate', async () => {
  const f = fixture();
  let registered!: () => void;
  const ready = new Promise<void>(resolve => {
    registered = resolve;
  });
  const run = createAccountSync({
    ...f,
    beforeSessions: signal =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () =>
          reject(new Error('opportunity ended')),
        );
        registered();
      }),
  });
  const uploading = run();
  await ready;
  const release = await acquireMeasurementActivity();
  await expect(uploading).resolves.toMatchObject({ outcome: 'cancelled' });
  expect(f.request).not.toHaveBeenCalled();
  release();
});

test('an archived server recording retires its queue without authentication failure', async () => {
  const f = fixture();
  f.store.retireSessionData = jest.fn();
  f.request.mockRejectedValue(
    Object.assign(new Error('removed'), { status: 410, code: 'DATA_REMOVED' }),
  );
  await f.run();
  expect(f.store.retireSessionData).toHaveBeenCalledWith('a', 's');
  expect(f.store.failSync).not.toHaveBeenCalled();
  expect(f.store.deferUpload).not.toHaveBeenCalled();
});

test('accepted manifests survive uploader recreation, preserve array order and are never replaced', async () => {
  const f = fixture();
  const state = new Map<string, unknown>();
  f.store.getUploadState = jest.fn(
    async (_owner: string, key: string) => state.get(key) ?? null,
  );
  f.store.saveUploadState = jest.fn(
    async (_owner: string, key: string, value: unknown) => {
      state.set(key, value);
    },
  );
  await f.run();
  f.request.mockClear();
  await createAccountSync(f)();
  expect(f.request.mock.calls.map((c: any[]) => c[0])).toEqual([
    '/sessions/s/complete',
  ]);
  f.store.sessionManifest.mockResolvedValue([{ ...record, version: 3 }]);
  f.request.mockClear();
  const result = await createAccountSync(f)();
  expect(result).toMatchObject({ outcome: 'failed', status: 409 });
  expect(f.request).not.toHaveBeenCalled();
  expect(f.store.setUploadStatus).toHaveBeenLastCalledWith(
    'a',
    's',
    'Action needed',
  );
});

test('a shared 180-second foreground deadline drains four segments in one run', async () => {
  const f = fixture();
  const sessions = Array.from({ length: 4 }, (_, i) => ({
    ...session,
    id: 's' + i,
  }));
  f.store.accountSessions.mockResolvedValue(sessions);
  f.store.sessionManifest.mockImplementation(
    async (_owner: string, id: string) => [
      { ...record, id, payload: { ...session, id } },
    ],
  );
  const sent = new Set<string>();
  f.store.getSyncBatch.mockReset();
  f.store.getSyncBatch.mockImplementation(
    async (_limit: number, _owner: string, id: string) => {
      if (sent.has(id)) return { records: [] };
      return { records: [{ ...record, id, payload: { ...session, id } }] };
    },
  );
  f.store.acknowledgeSync.mockImplementation(async (records: any[]) => {
    for (const r of records) sent.add(r.id);
  });
  f.request.mockImplementation(async (path: string, body: any) =>
    path.endsWith('/records')
      ? { acknowledged: body.records }
      : path.endsWith('/complete')
      ? { complete: true }
      : {},
  );
  const result = await f.run({ deadline: 180000 });
  expect(result).toMatchObject({
    acknowledged: 4,
    completed: 4,
    pending: false,
    outcome: 'complete',
  });
  expect(sent.size).toBe(4);
});

test('single-request idle steps resume manifest, records and completion while another chunk remains open', async () => {
  const f = fixture(),
    states = new Map();
  let acknowledged = false;
  f.store.getSyncBatch.mockReset().mockImplementation(async () => ({
    records: acknowledged ? [] : [record],
  }));
  f.store.acknowledgeSync.mockImplementation(async () => {
    acknowledged = true;
  });
  f.store.hasActiveSession.mockResolvedValue(true);
  f.store.getUploadState = async (_owner: string, key: string) =>
    states.get(key);
  f.store.saveUploadState = async (
    _owner: string,
    key: string,
    value: unknown,
  ) => {
    states.set(key, value);
  };
  const run = createAccountSync({ ...f, tripWindow: true });
  for (let i = 0; i < 3; i++) {
    const before = f.request.mock.calls.length;
    await run({ maxRequests: 1 });
    expect(f.request.mock.calls.length - before).toBe(1);
  }
  expect(f.request.mock.calls.map((c: any[]) => c[0])).toEqual([
    '/sessions/s/manifest',
    '/sessions/s/records',
    '/sessions/s/complete',
  ]);
  expect(f.store.acknowledgeSync).toHaveBeenCalledWith([
    expect.objectContaining({
      id: record.id,
      type: record.type,
      version: record.version,
    }),
  ]);
  expect(f.store.failSync).not.toHaveBeenCalled();
  expect(f.store.deferUpload).toHaveBeenCalledWith('a', 's', true);
});

test('registration hooks share the idle request limit instead of bypassing it', async () => {
  const f = fixture();
  const run = createAccountSync({
    ...f,
    beforeSessions: async (signal, request) => {
      await request('/trips/t', {}, 'a', 'PUT', signal);
      await request('/trips/t/payment', {}, 'a', 'PUT', signal);
    },
  });
  await expect(run({ maxRequests: 1 })).resolves.toMatchObject({
    outcome: 'pending',
    pending: true,
  });
  expect(f.request.mock.calls.map((c: any[]) => c[0])).toEqual(['/trips/t']);
});

test('a shared Retry-After deadline defers idle uploads without sending another request', async () => {
  const f = fixture();
  f.store.getUploadState = async (_owner: string, key: string) =>
    key.includes('retry-at') ? 100000 : null;
  await expect(f.run({ maxRequests: 1 })).resolves.toMatchObject({
    outcome: 'deferred',
    retryAt: 100000,
  });
  expect(f.request).not.toHaveBeenCalled();
});
