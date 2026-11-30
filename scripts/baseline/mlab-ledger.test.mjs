import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createMlabLedger } from './mlab-ledger.mjs';

test('reference allowance persists across runner recreation and conservatively retains orphaned reservations', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'skymeasure-quota-'));
  let now = 1000000000;
  const file = path.join(dir, 'ledger.json');
  try {
    let ledger = createMlabLedger(file, () => now);
    assert.equal((await ledger.reserve('one')).allowed, true);
    now += 6 * 3600000;
    ledger = createMlabLedger(file, () => now);
    assert.equal((await ledger.admission()).reason, 'QUOTA_BYTES');
    await ledger.settle('one', 200000000, false);
    assert.equal((await ledger.reserve('two')).allowed, true);
    await ledger.settle('two', 200000000, false);
    now -= 1000;
    assert.equal((await ledger.admission()).reason, 'QUOTA_SPACING');
    now += 25 * 3600000;
    assert.equal((await ledger.admission()).allowed, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
