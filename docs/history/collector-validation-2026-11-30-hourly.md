# Hourly M-Lab delivery — 30 November 2026

Pilot 1.4.1/code 17 uses configuration 3, policy
`flight-paper-core-2026-11-30-hourly` and consent
`skymeasure-paper-core-2026-11-30-hourly`. This report separates implementation,
read-only production replay and physical validation. Earlier configurations
remain historical evidence; their results are not retroactively changed.

## Implemented behavior

M-Lab opportunities occur in rounds 0, 4, 8… inside the existing exclusive
+12:30–14:00 window. Native Android, WebView reference and terminal clients
have no application byte cap, byte estimate or byte-based admission refusal.
The shared frequency ledger retains the 55-minute spacing, sixteen pair slots
per rolling day and 36-direction safeguard, including unfinished slots. Normal
time-based phases and cancellation/watchdog bounds remain. Ground and study
trips use the same guards. No M-Lab coordination or platform acceptance is
claimed. See [the policy and ledger definitions](../skymeasure/hourly-mlab.md).

Legacy charges are retained only as explicitly labelled migration history.
Observed download/upload payload is reported independently; unknown usage is
not zero. The app diagnostics, trip evidence, researcher view and exports show
captured ledger decisions. Existing consent/ownership and pending records are
preserved; new trips require the updated disclosure. The independent CDN,
diagnostic and live-upload allocations are unchanged.

ICMP and TCP views distinguish primary and fixed-IP control destinations,
including host/port and target filters. New on-demand
[protocol ZIP bundles](../measurements/protocol-bundles.md) retain all nested
probes/hops, window evidence and SHA-256 file hashes; large raw objects can be
downloaded as linked sidecars. Existing JSON and CSV downloads remain available.

## Automated checks

| Check | Observed result |
| --- | --- |
| Mobile Jest | 407 tests passed across 51 suites |
| Backend | 80 passed; one optional PostgreSQL integration test skipped |
| Terminal reference | 68 tests passed |
| Dashboard Playwright | 28 tests passed with sanitized fixtures |
| Native JVM | 12 app ledger tests and 10 SDK tests passed |
| Mobile/dashboard TypeScript and production dashboard build | Passed |
| Repository lint | No errors; 17 existing warnings |
| Offline browser worker test | Real bundled NDT7 workers completed against simulated sockets |

Fixtures cover migration, orphan expiry without freeing frequency slots,
unknown/zero byte counters, shared guards, old consent compatibility, target
classification, optional raw joins, archive hashes, partial uploads and export
cancellation cleanup. A simulated ninety-minute collector run admits two
hourly windows without overlapping measurement/upload work. A constant-memory
native fixture receives more than 5 GB of synthetic payload without a byte
refusal. Neither fixture contacts M-Lab or establishes physical link behavior.

## Isolated API deployment and saved-data replay

The isolated lab API release is `hourly-20261130-v141-d24ccce`; its previous
release remains available for rollback. HTTPS health returned 200 and an
unauthenticated protocol-export request returned 401. The separate UDP service
retained its running process. No database migration, data cleanup, unrelated
application change or DigitalOcean rollback-host change was performed.

A repeatable read-only snapshot of the preceding completed ground trip
reconciled all 1,413 expected record versions: 236 measurements, 744 events,
428 snapshots and five sessions. All 21 payload-file hashes in its generated
618,204-byte raw-inclusive ZIP verified. The trip contained four distinct
ICMP/TCP target groups. This checks export completeness on saved evidence,
not new collection accuracy. Original private records and local receipts are
excluded from the repository.

The preceding trip used configuration 2 and recorded pre-dispatch
`QUOTA_BYTES` skips. It contains no successful M-Lab measurement to reconstruct;
the new policy applies to future trips only.

## Physical and hosting status

The usual dashboard URL, `https://capstone-backend-henna.vercel.app`, was
updated through a non-forced fast-forward of its deployment branch. Vercel
reported success; the served measurement guide contains the configuration-3
hourly policy. The source pull request was merged. No hosting/account secrets
were changed.

The authorized Samsung Galaxy A34 was idle before an in-place APK update.
Installation succeeded without clearing app data; Android reports 1.4.1/code
17, and the app opened at the renewed disclosure. The user reviewed and
accepted it and authorized a ninety-minute ground test. A synthetic TEST141
trip started at 12:59:24 UTC / 16:59:24 Dubai time through the normal detector,
with TEST Etisalat provenance. Collection and its foreground service were
observed. Final Stop is planned for about 18:29 Dubai time. Completed hourly
windows and final reconciliation remain pending at this checkpoint; starting
the trip is not a completed physical validation.

The private ARM64 artifact is `build/pilot/1.4.1/SkyMeasure-pilot-arm64.apk`,
built from clean source `951192b3fe7dd66110f30964e1002ed0a5db2a19`.
Its SHA-256 is
`e4da012edef02a0fbfa2ffd44607ebf7b302de3cdee5c2149012bef09f43023e`.
APK v2 signature and the actual packaged public configuration, suite hash and
test registry verified. It is development-signed for private piloting. Private
phone receipts and original evidence stay under ignored `build/` paths.

Real-flight ASN admission accuracy, matched packet-level RTT validation,
captive-Wi-Fi routing, unplugged endurance and the full Android lifecycle
matrix remain unvalidated by this release. Hourly opportunities can still be
refused by M-Lab's shared-IP limits. Public recruitment requires approved study
text and protected enrollment.
