import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createMlabLedger } from './mlab-ledger.mjs';

test('frequency history survives recreation, keeps orphan slots and ignores byte amounts', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'skymeasure-frequency-'));
  let now = 1000000000;
  const file = path.join(dir, 'ledger.json');
  try {
    let ledger = createMlabLedger(file, () => now);
    assert.equal((await ledger.reserve('one')).allowed, true);
    now += 180000;
    ledger = createMlabLedger(file, () => now);
    let state = await ledger.admission();
    assert.equal(state.reason, 'QUOTA_SPACING');
    assert.equal(state.entries[0].status, 'orphaned');
    now += 3300000;
    assert.equal((await ledger.reserve('two')).allowed, true);
    await ledger.finish(
      'two',
      { observedDownloadBytes: 5000000000, observedUploadBytes: null },
      false,
      'timeout',
    );
    now += 3300000;
    state = await ledger.admission();
    assert.equal(state.allowed, true);
    assert.equal(state.usedPairs, 2);
    assert.equal(state.entries[1].observedDownloadBytes, 5000000000);
    assert.equal(state.entries[1].observedUploadBytes, null);
    now -= 4000000;
    assert.equal((await ledger.admission()).reason, 'CLOCK_ROLLBACK');
    now += 25 * 3600000;
    assert.equal((await ledger.admission()).usedPairs, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test('old full-allowance charges are historical evidence and not a byte refusal', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'skymeasure-migration-'));
  const file = path.join(dir, 'ledger.json');
  const now = 1000000000;
  try {
    await writeFile(
      file,
      JSON.stringify([
        {
          id: 'legacy:0',
          at: now - 4000000,
          charged: 2500000000,
          pending: false,
        },
      ]),
    );
    const s = await createMlabLedger(file, () => now).admission();
    assert.equal(s.allowed, true);
    assert.equal(s.entries[0].legacyChargedBytes, 2500000000);
    assert.equal(s.entries[0].charged, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test('sixteen hourly pairs exhaust count and malformed history fails closed', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'skymeasure-count-'));
  const file = path.join(dir, 'ledger.json');
  let now = 1000000000;
  const ledger = createMlabLedger(file, () => now);
  try {
    for (let i = 0; i < 16; i++) {
      assert.equal((await ledger.reserve(String(i))).allowed, true);
      await ledger.finish(String(i), null, false, 'network');
      now += 3300000;
    }
    assert.equal((await ledger.admission()).reason, 'QUOTA_COUNT');
    await writeFile(file, 'broken');
    assert.equal((await ledger.admission()).reason, 'STORAGE');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
