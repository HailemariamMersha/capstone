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

/** Frequency history only. Report observed bytes without inferring missing traffic. */
export function createMlabLedger(file, now = Date.now) {
  let rows = [];
  const policy = SUITE.mlab.profiles[SUITE.mlab.profile];
  async function load() {
    try {
      rows = JSON.parse(await readFile(file, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error('M-Lab ledger unavailable');
      rows = [];
    }
    if (
      !Array.isArray(rows) ||
      rows.length > 4096 ||
      rows.some(
        r =>
          !Number.isSafeInteger(r.at) || r.at < 0 || typeof r.id !== 'string',
      )
    )
      throw new Error('Malformed M-Lab ledger');
    rows = rows
      .filter(r => r.at > now() - 86400000)
      .map(r => {
        if ('charged' in r) {
          r.legacyChargedBytes = r.charged;
          delete r.charged;
          r.migrated = true;
        }
        r.status ??= r.pending ? 'pending' : 'migrated';
        if (r.pending && now() - r.at >= SUITE.mlab.orphanAfterMs) {
          r.pending = false;
          r.status = 'orphaned';
        }
        return r;
      })
      .sort((a, b) => a.at - b.at);
  }
  async function save() {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file + '.tmp', JSON.stringify(rows) + '\n', {
      mode: 0o600,
    });
    await rename(file + '.tmp', file);
  }
  async function locked(action) {
    await mkdir(path.dirname(file), { recursive: true });
    const lock = await open(file + '.lock', 'wx', 0o600);
    try {
      return await action();
    } finally {
      await lock.close();
      await unlink(file + '.lock');
    }
  }
  function spacing(at, window) {
    const previous = rows.filter(r => r.at > at - 86400000).at(-1);
    return previous &&
      window?.tripId &&
      window.roundIndex === policy.initialSpacingRounds &&
      previous.tripId === window.tripId &&
      previous.roundIndex === 0 &&
      at - previous.at <= 3600000
      ? policy.initialMinSpacingMs
      : policy.minSpacingMs;
  }
  function reason(at, window) {
    const recent = rows.filter(r => r.at > at - 86400000);
    return recent.some(r => r.at > at)
      ? 'CLOCK_ROLLBACK'
      : recent.length >= policy.maxRunsPer24h
      ? 'QUOTA_COUNT'
      : recent.reduce((n, r) => n + (r.directionStarts ?? 2), 0) + 2 >
        SUITE.mlab.maxDirectionStartsPer24h
      ? 'QUOTA_DIRECTIONS'
      : recent.some(r => at - r.at < spacing(at, window))
      ? 'QUOTA_SPACING'
      : 'eligible';
  }
  function snapshot(window) {
    const why = reason(now(), window);
    const candidates = [
      now(),
      ...rows.flatMap(r => [
        r.at + policy.minSpacingMs,
        r.at + (policy.initialMinSpacingMs ?? policy.minSpacingMs),
        r.at + 86400000,
      ]),
    ].sort((a, b) => a - b);
    return {
      ledgerVersion: 3,
      capturedAt: now(),
      profile: SUITE.mlab.profile,
      allowed: why === 'eligible',
      reason: why,
      usedPairs: rows.length,
      maxPairs: policy.maxRunsPer24h,
      minSpacingMs: spacing(now(), window),
      maxDirectionStarts: SUITE.mlab.maxDirectionStartsPer24h,
      nextEligibleAt:
        candidates.find(t => t >= now() && reason(t, window) === 'eligible') ??
        null,
      byteAccounting: 'observed_application_payload_only',
      entries: rows.map(r => ({
        ...r,
        ageMs: Math.max(0, now() - r.at),
        expiresAt: r.at + 86400000,
      })),
    };
  }
  return {
    async admission(window) {
      try {
        await load();
        return snapshot(window);
      } catch {
        return { allowed: false, reason: 'STORAGE' };
      }
    },
    async reserve(id, window) {
      return locked(async () => {
        await load();
        const decision = snapshot(window);
        if (!decision.allowed) return decision;
        if (rows.some(r => r.id === id))
          return { ...decision, allowed: false, reason: 'DUPLICATE_RUN' };
        rows.push({
          id,
          at: now(),
          pending: true,
          status: 'pending',
          directionStarts: 2,
          observedDownloadBytes: null,
          observedUploadBytes: null,
          migrated: false,
          ...(window?.tripId
            ? { tripId: window.tripId, roundIndex: window.roundIndex }
            : {}),
        });
        await save();
        return decision;
      });
    },
    async observe(id, usage) {
      return locked(async () => {
        await load();
        const r = rows.find(r => r.id === id);
        if (!r) return;
        for (const [key, value] of Object.entries(usage))
          if (
            ['observedDownloadBytes', 'observedUploadBytes'].includes(key) &&
            value != null
          ) {
            if (!Number.isSafeInteger(value) || value < 0)
              throw new Error('Invalid byte observation');
            r[key] = Math.max(r[key] ?? 0, value);
          }
        r.observedAt = now();
        await save();
      });
    },
    async finish(id, usage, complete, stopReason) {
      return locked(async () => {
        await load();
        const r = rows.find(r => r.id === id);
        if (r) {
          for (const key of ['observedDownloadBytes', 'observedUploadBytes'])
            if (usage?.[key] != null)
              r[key] = Math.max(r[key] ?? 0, usage[key]);
          r.pending = false;
          r.status = complete ? 'completed' : 'interrupted';
          r.reason = stopReason;
          r.finishedAt = now();
          await save();
        }
        return snapshot();
      });
    },
  };
}
