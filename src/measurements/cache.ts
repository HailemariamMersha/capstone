/** Header observations, not a claim that a cache is in a particular city. */
export function parseCache(headers: Record<string, string>) {
  const h = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const rawStatus = h['cf-cache-status'] ?? h['x-cache'] ?? null;
  const layers = (h['x-cache'] ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const values = h['cf-cache-status']
    ? [h['cf-cache-status'].toUpperCase()]
    : layers.map(s => s.toUpperCase());
  const status: 'HIT' | 'MISS' | 'UNKNOWN' =
    values.length && values.every(s => s === 'HIT')
      ? 'HIT'
      : values.length && values.every(s => s === 'MISS')
      ? 'MISS'
      : 'UNKNOWN';
  const servedBy = (h['x-served-by'] ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const edgeCodes = [
    ...new Set(
      [
        h['cf-ray']?.match(/-([a-z]{3})$/i)?.[1]?.toUpperCase(),
        ...servedBy.flatMap(s =>
          [...s.matchAll(/(?:\b|[-_])([A-Z]{3})(?:\b|[-_])/g)].map(m => m[1]),
        ),
      ].filter((s): s is string => !!s),
    ),
  ];
  const age =
    h.age == null || !/^\d+$/.test(h.age.trim()) ? null : Number(h.age);
  return {
    status,
    rawStatus,
    layers,
    servedBy,
    edgeCodes,
    ageSeconds: age != null && Number.isSafeInteger(age) ? age : null,
  };
}
