type Row = Record<string, any>;
const iso = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n)
    ? new Date(n).toISOString()
    : null;
/** One logical reservation, joined from append-only lifecycle evidence. */
export function scheduleWindows(events: Row[]): Row[] {
  const windows = new Map<string, Row>();
  const stages = [
    'round_plan',
    'round_window_admission',
    'round_window_started',
    'round_window_released',
  ];
  for (const event of [...events].sort(
    (a, b) => stages.indexOf(a.kind) - stages.indexOf(b.kind),
  )) {
    if (
      ![
        'round_plan',
        'round_window_admission',
        'round_window_started',
        'round_window_released',
      ].includes(event.kind)
    )
      continue;
    const d = event.details ?? {};
    const w = d.window ?? (event.kind.startsWith('round_window_') ? d : null);
    if (!w?.id) continue;
    const row = windows.get(w.id) ?? {
      windowId: w.id,
      roundId: d.roundId,
      profile: d.profile,
    };
    Object.assign(row, {
      plannedStartAt: iso(w.startAt),
      plannedEndAt: iso(w.endAt),
      admitted: w.admitted,
      actualStartAt: iso(w.startedAt),
      actualReleaseAt: iso(w.releasedAt),
      mlabFinishedAt: iso(w.mlabFinishedAt),
      status: w.finished
        ? w.interrupted
          ? 'interrupted'
          : 'released'
        : w.startedAt != null
        ? 'started'
        : w.admitted === true
        ? 'admitted'
        : w.admitted === false
        ? 'not_admitted'
        : 'planned',
      reason: w.reason ?? row.reason,
      excludedIcmpBursts:
        w.admitted == null
          ? null
          : w.admitted
          ? w.excluded?.icmp_burst ?? null
          : 0,
      excludedUdpBursts:
        w.admitted == null
          ? null
          : w.admitted
          ? w.excluded?.udp_echo ?? null
          : 0,
      excludedTcpAttempts:
        w.admitted == null
          ? null
          : w.admitted
          ? w.excluded?.tcp_connect ?? null
          : 0,
      countsScope: 'planned_opportunities_not_packets',
    });
    if (d.profile) row.profile = d.profile;
    windows.set(w.id, row);
  }
  return [...windows.values()];
}
