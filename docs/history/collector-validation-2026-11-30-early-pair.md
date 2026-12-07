# Initial M-Lab pair schedule — 30 November 2026

Pilot 1.4.2/code 18, configuration 4, policy
`flight-paper-core-2026-11-30-early-hourly`, consent
`skymeasure-paper-core-2026-11-30-early-hourly` and Mac `baseline-6` implement two
first-hour opportunities followed by hourly opportunities. No live measurement
or flight-detection accuracy is inferred from the implementation checks below.

## Schedule and admission

Round indices are 0, 2, 6, 10… rather than 0, 4, 8… . With the default
fifteen-minute rounds and +12:30–14:00 exclusive window, tests are near minutes
13, 43, 103, 163… after first qualification. Each test means a download/upload
pair. The first-hour interval is thirty minutes; later opportunities are hourly.

The shorter thirty-minute native/file-ledger cooldown requires the immediately
preceding recorded start to belong to the same trip's round zero. Only that
trip's initial second window can claim it. Another trip, a manual test or a
repeated second-window request retains the ordinary fifty-five-minute guard.
Failed/pending/orphaned starts retain count/spacing history. Installation-wide
limits remain sixteen pairs and 36 directions per rolling day, shared by ground
and study runs. Starting another trip does not reset history. A one-hour plan
has two opportunities, a fourteen-hour plan fifteen and a twenty-four-hour plan
twenty-five; actual dispatch remains limited by the shared rolling quota and
network/window availability. These are opportunities, not guaranteed results.

A spacing refusal can reserve the original exclusive window with a deferred
launch when `nextEligibleAt` leaves the full sixty-second watchdog plus
ten-second cleanup before its end. It records `eligible_after_spacing`,
`launchAt` and `deferredUntil`. The actual dispatch rechecks the ledger using
trip/round identity; no count is consumed just by admission, and work never
starts before the cooldown expires. Late eligibility outside that bound stays
a skip. Windows are not extended and missed slots do not catch up.

The Android adapter and Mac use the same configuration and planner. The native
ledger stores trip/round provenance; the Mac records it in its private ledger.
The two devices retain separate local histories. Manual browser-reference
tests use ordinary spacing. Byte accounting remains observational, without an
M-Lab byte cap. Existing CDN/diagnostic/live-upload allocations are unchanged.

## Compatibility and disclosure

New trips require the revised publication/data-use disclosure. Previous
configuration-3 policy and consent remain accepted for historical uploads;
earlier versioned policies remain accepted too. Saved configuration snapshots
without initial-spacing fields retain their original cadence. Ledger migration
does not clear starts or relabel historical charges as observed usage.

No database migration is required. Backend deployment must precede new-pilot
enrollment; only isolated SkyMeasure services may be changed on the shared lab
host. M-Lab's external limits still apply, and its integration guidance
recommends four tests daily. No platform coordination is claimed. See
[current policy](../skymeasure/hourly-mlab.md) and [M-Lab guidance](https://www.measurementlab.net/kb/test-rate-limits/).

## Validation

| Check | Result |
| --- | --- |
| Mobile | 412 tests passed across 51 suites |
| Mac reference | 75 tests passed |
| Native JVM | 14 app tests and 10 SDK tests passed |
| Backend | 81 passed, one optional PostgreSQL test skipped |
| Browser | 28 Playwright tests passed |
| Mobile/dashboard TypeScript and dashboard production build | Passed |
| Lint | No errors; 17 existing repository warnings |

Tests cover the thirty-minute first gap, subsequent hourly gap, cooldown
deferral without shortened watchdogs, native context propagation, ledger
recreation, cross-trip refusal, repeated-exception refusal, orphan/count
retention, old consent uploads and the unchanged absence of byte refusals.
An integrated fake-clock phone test verifies that the second dispatch waits
for `nextEligibleAt` inside its original window. Long schedule fixtures cover
fourteen and twenty-four hours. These checks do not contact public M-Lab.

## Delivery verified — 1 December 2026

The development-signed ARM64 APK was built from clean source
`e12d30f04bf2f0fc67c61806cdb435947122b6f1`. Its SHA-256 is
`0e862d11c7841c67bbb66cde2c8f59a30b3790f1e8e1379caee85dd711857dee`.
APK v2 signature, actual bundled public settings, registry and configuration-4
hash verified. The artifact is `build/pilot/1.4.2/SkyMeasure-pilot-arm64.apk`;
the source/checksum manifest is optional sharing metadata.

The isolated API release `early-20261130-v142-e12d30f` passed staging checks
and replaced `hourly-20261130-v141-d24ccce`, which remains available for
rollback. A repeatable read-only replay reconciled all 1,386 versions from the
latest configuration-3 trip and verified all 21 ZIP payload hashes. The previous
hourly consent remained accepted. Live health returned 200; unauthenticated
research exports returned 401. The UDP process was unchanged. No database
migration, original-data rewrite, unrelated service change or rollback-host
change occurred.

The tested source was pushed in separate commits and promoted through a normal
fast-forward of the dashboard deployment branch. Vercel reported success; the
usual dashboard URL serves the new policy and early-round guide.

The authorized Samsung phone was idle before an in-place update. Installation
succeeded without clearing app data; Android reports 1.4.2/code 18. Its process
survived launch and no trip/upload service was running. The phone remained at
the system lock screen, so participant UI review and physical two-first-hour
collection were not performed. No consent was accepted and no live speed test
was started by these checks. The participant must review the revised disclosure
before the next trip.

Earlier paired runs used configuration 3 and cannot validate this new cadence.
Real-flight detection, unplugged endurance and packet-level timing accuracy
remain separate validation tasks. Original private receipts and datasets stay
in ignored local build paths.
