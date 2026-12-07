# Configurable rounds and upload isolation — 30 November 2026

Implementation: `paper-core-v2`, configuration 2, policy `flight-paper-core-2026-11-29`, collector `collector-scheduler-2026-11-29`, Android pilot 1.4.0/code 16. This report distinguishes implementation checks from physical measurement validation. Historical exports retain their original policy and interpretation.

## Implemented behavior

The shared [suite JSON](../../src/config/suite.json) drives phone defaults, Android assets and the Mac reference. Validation rejects unsupported values. Each new trip and segment records the complete resolved snapshot, config version and canonical SHA-256. A configured pilot build checks the packaged registry and its hash; Gradle tracks suite JSON as a Hermes bundle input. No remote-config endpoint was added.

| Round offset | Ordinary work |
| --- | --- |
| Minute grid | Primary google.com ICMP / UDP echo-server / google.com TCP |
| +0:30 | Resolver discovery |
| +1, +3, +5, +7, +9 min | Five traceroutes, rotating target order |
| +2, +4, +6, +8, +10 min | Five identical-object CDN comparisons, rotating provider order |
| +11 min | Separate ICMP / TCP fixed-IP control at 142.250.190.238 |
| +12:30–14:00, designated rounds only | Conditional exclusive M-Lab reservation |

A reservation is admitted before conflicting ordinary opportunities are excluded. A refused reservation leaves an ordinary round. An admitted reservation stays exclusive after early completion; passive control and durable writes continue. Full attempt deadlines and pre-window guards exclude two ICMP bursts, one UDP burst and two TCP opportunities by default. Those counts describe planned opportunities, not packets or unexplained gaps. Late work, process gaps and early Stop remain separate evidence. Direction records preserve actual socket-open/end observations and UUIDs where provided; partial client rates carry separate source, bytes and elapsed seconds.

The default `spread4` profile has six-hour opportunities, four pair reservations per rolling day and 355-minute minimum spacing. The byte allowance is 2,500,000,000 application payload bytes across both directions and all trips. Native persistent reservations survive restart/account changes; unknown work stays conservatively charged. A separate hourly profile remains disabled pending documented coordination and renewed hourly consent. Its local 36-direction guard does not establish availability behind shared NAT. M-Lab currently documents shared-IP sliding limits and a four-tests/day integration recommendation; hourly testing requires discussion with the platform. See [M-Lab rate limits](https://www.measurementlab.net/kb/test-rate-limits/) and [integration guidance](https://www.measurementlab.net/develop/). No coordination message was sent by this implementation.

Measurement rounds, durable local writes, closed chunks and uploads now have independent lifecycles. Chunk closure waits for bounded work; it neither aborts it nor forces a fixed upload pause. One resumable upload request uses a real idle gap, an absolute deadline and a cleanup guard. Cached trip/session manifests, gzip, 200-record/512 KiB targeting, exact acknowledgements, response accounting, Retry-After and the existing foreground drain remain. Trip registration and payment requests share the same one-request step limit. Prepared requests are durable; surviving unknown dispatches become explicit journal evidence. Operational events exclude payment identifiers and their guessable hashes.

ASN remains the admission criterion with no new participant sign-in screen. Route changes invalidate identity and cancel old-route work. Verified direct Wi-Fi / VPN-over-Wi-Fi routes use the selected network; an unverified underlying route is unavailable. The app does not prove that all VPN products carry every probe protocol correctly.

## Automated validation

| Check | Result |
| --- | --- |
| Mobile/core Jest | 403 tests across 50 suites passed |
| Backend pytest on disposable SQLite | 75 passed; one optional PostgreSQL-specific check skipped |
| Mac/reference fixtures | 66 passed |
| Dashboard browser fixtures | 25 passed |
| Native NDT7 unit tests | 11 passed |
| Mobile/dashboard TypeScript | Passed |
| Android Kotlin compilation | Passed |
| Next.js production build | Passed, including an isolated build without mobile node_modules |
| Root ESLint | No errors; 17 warnings in the existing UI/async patterns |

Coverage includes canonical hash stability, validation rejection/fallback, configured offsets, 14/24-hour scheduling fixtures, rolling ledger recreation/clock rollback/orphan reservations, early M-Lab completion, quota refusal, a 90-second final CDN, late work before a window, native HTTP cleanup, credential-refresh backoff, single-request registration/record/completion resumption, Retry-After, window joins independent of export order, primary/control medians, researcher denial and window downloads. These tests use simulated clocks, mocked services or local transports; they do not establish real-flight accuracy, capacity or Android endurance.

Reproduce with the contributor commands, `npm run suite:check`, `npm run baseline:test`, and `./gradlew :app:compileDebugKotlin :ndt7:testDebugUnitTest` under `android/`. Shared dictionary checks remain in the mobile/export tests. Documentation is regenerated through `suite:docs`, `measurements:docs` and `skymeasure:docs`.

## Upload evidence and performance acceptance

The private historical export supplied for review contains eighteen upload-request observations: median 3,079.5 ms and worst 6,191 ms. Their stage medians were 3,070 ms for trip registration, 2,705 ms for session manifests, 4,349 ms for records and 1,861 ms for completion. This is a historical baseline, not a result from the new build. It lacks per-request session IDs and Server-Timing headers, so it cannot support a measured per-chunk median or auth/database/body breakdown. The sanitized [aggregate](../skymeasure/data/upload-baseline-2026-11-30.json) contains no original records or participant identifiers.

`npm run uploads:report -- --input <export-or-journal.json> --out <new-directory> [--before <baseline.json>]` now reports observed stage/phase medians and worst values, unknown dispatches, and identifiable reconciled-segment totals. `uploads:size` still models payload sizes only. Neither command turns a simulated model into a measured speedup.

The requested matched replay demonstrating an improvement against approximately twelve seconds per chunk remains pending. Immutable manifest registration, record ingestion and completion remain distinct API operations: registration fixes the expected ID/version set, ingestion durably acknowledges bounded batches, and completion checks reconciliation. They are resumable independently; this increment does not pretend they became one atomic endpoint. A future combined endpoint must preserve those guarantees.

## Device and staging acceptance

The connected Samsung Galaxy A34 initially had a 1.3.0 foreground task. It was not force-stopped or cleared. After that service stopped, installing the candidate preserved its data. The release launch check caught a resolver mismatch: Metro selected raw `suite.json` for extensionless `suite` imports, whereas Jest preferred `suite.ts`. The validated code module is now named `suiteConfig.ts`; all consumers and build inputs use that unambiguous path. A regression check uses Metro's real resolver for consent, defaults and benchmark startup, and the pilot builder requires it before packaging. Rebuilt phone-launch results belong in the local release receipt; this fix alone is not measurement validation.

Still required for this build: a consented physical ground run with the new APK; a locked/background Stop-to-final-receipt timing check; paired fixed-IP and primary comparisons; Facebook ICMP reached/hops outcome; direct Wi-Fi, captive Wi-Fi/cellular and VPN protocol checks; controlled delay/loss/rate experiments; and the Android lock/Recents/reboot/force-stop matrix. Simulations and previous-version phone successes do not satisfy those checks. No new live M-Lab run was launched during code validation.

The isolated candidate release passed a live read-only PostgreSQL preflight over two existing trips (eight protocol groups and two control views). Its private loopback API returned healthy status and rejected an unauthenticated schedule-window request with HTTP 401. Previous paper consent remained accepted and both paper-core-v1/v2 were recognized.

The lab API was then switched to `rounds-20261130-v140-f5dd94f`, retaining `paper-20261125-v130-b2301f1` for rollback. Post-switch loopback health returned HTTP 200 and unauthenticated researcher access returned HTTP 401. The separate UDP service remained active with the same process ID; the temporary preview service was stopped. No unrelated services or DigitalOcean resources were changed. APK configuration/signature checks and deployment receipts are local build artifacts; their results do not replace the pending physical checks above.

External HTTPS health, authentication denial, fixed-size probe responses, CORS and disabled legacy ingestion passed. Two faster smoke bursts each received 19/20 UDP replies; a reference burst at the app's actual 250 ms spacing received 20/20. The UDP service was not changed. These small checks show reachability at that time, not a reliability estimate or an explanation for the historical phone/reference RTT difference.

The backend update is additive JSON/configuration and query support, with no destructive schema migration. Deploy only the isolated SkyMeasure API, retain the previous release for rollback and verify unauthenticated researcher denial plus old/new-policy ingestion before distributing the APK. The separate UDP service, unrelated shared-host applications and DigitalOcean rollback host must remain unchanged.

## Fixed contracts and remaining research

Some values intentionally remain protocol/library contracts rather than freely editable experiments: ICMP's existing 64-byte correlation pattern and TTL 64, its two-second per-probe burst timeout; CPSUDP1's exact 128-byte datagram/sequence ceiling and three-second reply grace; sequential traceroute ports starting at 33434; and the thirty-second detector evaluation cadence. The validator rejects unsupported UDP sizes/counts rather than silently sending packets the existing server cannot echo. Changing that wire protocol requires coordinated server/reference changes and validation. DNS/TLS cache state and callback scheduling remain method limitations.

Proceed with the library collector and the new separate fixed control, keeping completed/partial/skipped/interrupted outcomes distinct. Diagnose the observed UDP phone/reference difference with packet capture and same-destination timing before attributing it to a library. Validate Facebook's protocol change empirically. Optional export-time hop-ASN enrichment, remote config, new measurement families and handset kernel collection remain deferred. Public recruitment still requires approved research text, protected enrollment and flight/device validation.
