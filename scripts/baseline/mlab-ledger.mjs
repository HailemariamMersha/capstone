import {
  readFile,
  writeFile,
  mkdir,
  rename,
  open,
  unlink,
} from 'node:fs/promises';
import path from 'node:path';
import { SUITE } from '../../src/config/suiteConfig.ts';

/** Explicitly authorized reference runs share one local rolling ledger. */
export function createMlabLedger(file, now = Date.now) {
  let rows = [];
  async function load() {
    try {
      rows = JSON.parse(await readFile(file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error('M-Lab ledger unavailable');
      rows = [];
    }
    if (
      !Array.isArray(rows) ||
      rows.some(
        r =>
          !Number.isSafeInteger(r.at) ||
          !Number.isSafeInteger(r.charged) ||
          r.charged < 0,
      )
    )
      throw new Error('Malformed M-Lab ledger');
    rows = rows.filter(r => r.at > now() - 86400000);
  }
  async function save() {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, JSON.stringify(rows) + '\n', {
      mode: 0o600,
    });
    await rename(`${file}.tmp`, file);
  }
  async function locked(action) {
    await mkdir(path.dirname(file), { recursive: true });
    const lock = await open(`${file}.lock`, 'wx', 0o600);
    try {
      return await action();
    } finally {
      await lock.close();
      await unlink(`${file}.lock`);
    }
  }
  const policy = SUITE.mlab.profiles[SUITE.mlab.profile];
  async function admission() {
    await load();
    const remainingBytes = Math.max(
      0,
      policy.byteBudgetPer24h - rows.reduce((n, r) => n + r.charged, 0),
    );
    const recent = rows.filter(r => !r.pending && !r.partial).slice(-3);
    const estimate = recent.length
      ? Math.max(...recent.map(r => r.charged), 1)
      : SUITE.mlab.initialEstimateBytes;
    const reason =
      rows.length >= policy.maxRunsPer24h
        ? 'QUOTA_COUNT'
        : rows.reduce((n, r) => n + (r.directionStarts ?? 2), 0) + 2 >
          SUITE.mlab.maxDirectionStartsPer24h
        ? 'QUOTA_DIRECTIONS'
        : rows.some(r => now() - r.at < policy.minSpacingMs)
        ? 'QUOTA_SPACING'
        : remainingBytes < estimate
        ? 'QUOTA_BYTES'
        : 'eligible';
    return { allowed: reason === 'eligible', reason, remainingBytes };
  }
  return {
    async admission() {
      try {
        return await admission();
      } catch {
        return { allowed: false, reason: 'STORAGE' };
      }
    },
    async reserve(id) {
      return locked(async () => {
        const decision = await admission();
        if (!decision.allowed) return decision;
        rows.push({
          id,
          at: now(),
          charged: decision.remainingBytes,
          pending: true,
          directionStarts: 2,
        });
        await save();
        return decision;
      });
    },
    async settle(id, bytes, partial) {
      return locked(async () => {
        await load();
        const row = rows.find(r => r.id === id);
        if (row) {
          row.charged = Math.ceil(bytes);
          row.pending = false;
          row.partial = partial;
          await save();
        }
      });
    },
  };
}
