# SkyMeasure current validation index

## 7 December 2026: pilot 1.4.3 installation

Built pilot **1.4.3 / code 19** from clean source commit `fda0c8a`. The configured ARM64 APK and manifest are in ignored `build/pilot/1.4.3/`; `build/pilot/current/` now references the same artifacts and its previous contents are preserved separately. The APK SHA-256 is `937ecb5485c046d4c4da0c73a3393cf2cf4614e318c55b554360b189bfa5ef4a`.

The packaged public configuration and suite asset passed the builder's checks. The Hermes bundle additionally contains `us-ashburn`. Configuration remains version 4; the resolved suite hash is `125057761d56b43a5d46917235c8cee424b74e402599be5ef520af5a9971ea47`, reflecting the region label. Measurement methods, admission policy, first-hour/hourly M-Lab schedule and consent version did not change. Existing records retain their original configurations.

Installed with `adb install -r` on the connected Samsung SM-A346E (Android 13), without uninstalling or clearing data. Android reports version 1.4.3/code 19 and the same application UID. Starting MainActivity returned `Status: ok` and the process remained running. The phone was locked during the UI hierarchy check, so the Home screen and a new collection/upload run were **not** validated. No trip or M-Lab benchmark was started.

After the clean dependency install, Metro incorrectly reported an existing navigation-library file as missing. Resetting Metro alone did not resolve it; removing/recreating only this repository's Watchman root did. JavaScript bundling and the subsequent configured release build then passed. No dependency patch or measurement-code change was required.

## 7 December 2026: software-submission cleanup

Canonical submission branch: **`main`**, with the matching app source retained on `feature/skymeasure-participant-dashboard`. This is software review, not a final research evaluation. The manuscript is excluded from the submitted tree and retained at commit `c896876`; the ignored local manuscript copy and original measurement evidence were preserved. Dated reports moved to the [history index](../history/README.md). Older sections below retain their recorded dates and scope.

| Fresh check on the cleanup tree | Result |
| --- | --- |
| Root and dashboard `npm ci` | Passed using pinned lockfiles; root patches and bundled reference assets regenerated |
| Root TypeScript | Passed |
| Root lint with `--max-warnings=0` | Zero errors and zero warnings |
| Collector Jest suite | 51 suites, 412 tests passed |
| Baseline suite | 75 tests passed |
| Backend pytest | 81 passed, one optional PostgreSQL check skipped, two dependency warnings |
| Dashboard production build | Passed |
| Dashboard TypeScript | Passed |
| Dashboard Playwright | 28 browser tests passed |
| `npm run suite:check` | Passed: `paper-core-v2`, configuration 4, unchanged bundled hash `ed03793a012f14b576f72f06b881904d3d1363c03297cd91f9b3930ce2c4d22a` |
| Generated dictionary, suite and dashboard guides | Regenerated; local file links and current-branch GitHub file targets resolve |
| Gitleaks 8.30.1, redacted all-ref history scan | No leaks in 196 pre-cleanup commits; official binary SHA-256 verified |
| Debug keystore | Byte-for-byte match with official React Native 0.84.1 template; file SHA-256 `221e0a3106aa4c3ccc154e0a418b55020b3f9ea6e84f92e8749cd9e2f39f5e58` |

There are **596 passing automated tests** across these suites. No new APK build, physical-phone run, service deployment or flight experiment was part of this cleanup. The optional PostgreSQL policy check still needs its deliberately configured disposable test database. Tests use mocks/local fixtures; they do not establish deployed RLS, real-flight detection, unplugged endurance, iOS support or packet accuracy.

The official Gitleaks binary was installed under ignored build tooling after release-checksum verification; reports remain private. The scan is not an anonymity guarantee or a dependency-security audit. The standard debug key is intentionally public and is not production signing material.

**Dependency follow-up:** the clean root installation's npm advisory report lists 55 affected dependency entries (one low, 38 moderate, fourteen high and two critical). Critical entries are transitive `cross-spawn` and `shell-quote`, reachable through CLI/build tooling. This does not establish exploitability in the installed mobile app, but must not be treated as a clean dependency audit. Lockfiles and measurement-library versions were intentionally not changed here; remediation and regression validation remain separate work before public production distribution. The redacted secret scan and passing tests do not resolve these advisories.

The code-only lint changes preserve behavior: stable icon renderers, an extracted pagination style, non-shadowing variable names, explicit fire-and-forget statements and narrowly explained fake-timer assertion suppressions. Measurement policy/configuration, package IDs, production services and experiment branches are unchanged.

## 30 November: two first-hour M-Lab pairs, then hourly

Configuration 4 and pilot 1.4.2 add a linked same-trip early second pair, native
dispatch guards and deferred cooldown inside the existing exclusive window.
The Mac harness follows the same schedule; historical consent/configuration
and pending records remain valid. See the [dated early-pair report](../history/collector-validation-2026-11-30-early-pair.md)
for test results, frequency semantics and deployment/physical-test status.

## 30 November: hourly M-Lab, target evidence and protocol bundles

Pilot 1.4.1 removes application M-Lab byte caps across Android, WebView and the
terminal reference, while retaining shared count/spacing and time guards.
Observed payload and migrated/orphaned frequency history are exposed in
diagnostics and exports. ICMP/TCP targets are separated, and read-only protocol
ZIP exports preserve probes, hops and optional raw evidence. See the
[dated hourly delivery report](../history/collector-validation-2026-11-30-hourly.md) for
automated checks, isolated API replay and the separate physical-test status.
This supersedes the default byte/spacing policy in the earlier 1.4.0 report.

## 30 November: configurable suite and independent upload steps

See [the current implementation/validation report](../history/collector-validation-2026-11-30.md) for configuration, exclusive M-Lab windows, fixed-IP controls, resumable uploads and automated results. Physical-phone reliability, new paired measurements and the matched upload performance replay remain pending for this build. Dated successes below validate only their respective earlier versions.

## 23 November: compressed delivery and boundary grace

Pilot 1.2.6 adds gzip/200-record targeting, durable manifest acknowledgements,
compact trip receipts and service-owned post-Stop draining. Light probes receive
up to ten seconds of boundary grace; application interruptions are shown
separately from failures. New downloads use 500,000 bytes / 45 seconds while
historical policies retain their saved values.

364 mobile tests, 70 backend tests, 23 browser tests, eight native tests and 26
baseline tests passed; one optional PostgreSQL integration check was skipped.
Both TypeScript projects and the production dashboard build passed. A fresh
monitoring-only phone check reconciled 10/10 records about nine seconds after
Stop; an earlier failed transport check retained and later reconciled all 13
records. The completed 5 h 12 min ground run reconciled **6,251/6,251 record
versions across 21 segments**, with 963 measurements, two quota-blocked M-Lab
parents and one participant interruption. Its final locked-screen upload took
34.262 seconds. The final shareable APK separately reconciled 17/17 versions
with the app removed from Recents after Wi-Fi rejoined, and 10/10 versions in a
60.589-second locked-screen upload. Rejoining required waking Android Wi-Fi
settings; unattended locked-screen association is not established. An Android 16
synthetic emulator check verified OS-expiration cancellation, preservation of
fourteen pending versions and duplicate-free retry, and exposed/fixed adoption
of a screen-owned pass by the service. See the
[dated delivery report](../history/upload-validation-2026-11-23.md) for faults found,
exact conditions, results and remaining platform checks.

## 21 November: overnight archive and fresh end-to-end ground test

The participant's existing 11 h 18 min trip was closed and all 46 local segments preserved: 2,078 measurements, including five unsuccessful records. A fresh 9 min 58 s AS5384 ground trip recorded 32 successful measurements, including 90/90 ICMP replies, 180/180 UDP replies, 9/9 TCP connections, a library-reported traceroute completion, both fixed-size transfers and both M-Lab directions (130.851/103.195 Mbps). Required NetID stayed in its separate payment mapping; new configuration omitted expected duration.

Wi-Fi loss paused the fresh trip, Stop worked offline, and restored connectivity initiated uploads without pressing Retry. All 225 IDs/versions reconciled; the phone showed Uploaded and acknowledged the final trip revision. Completion took about 14.25 minutes amid older backlogs and involved app reopening during read-only diagnosis, so closed-app delivery is not established. No measurement values were changed. See [the dated report](../history/collector-validation-2026-11-21.md) for exact outcomes, power-status caveats and limitations.

## 20 November: NetID, fixed hourly transfers and automatic foreground retries

**Later phone-test preparation:** Pilot 1.2.3/code 11 was installed as an update on the Samsung Galaxy A34, retaining app data. The opt-in selected-Wi-Fi check reported AS5384 / Etisalat, available ASN data and a pilot-test match. A consistent read-only logical backup covered all six existing research tables and 150,777 rows; a separate SQLite round trip and compressed-file record count verified it. The shared host's PostgreSQL 12 dump client could not dump Supabase PostgreSQL 17, so no host packages were installed; the root-protected logical backup retained PostgreSQL table definitions and RLS flags. The additive payment-table migration and isolated API release `netid-hourly-20261120-v123` then passed health, schema, ownership, RLS and browser-role-denial checks. The previous API release remains available for rollback and the UDP PID was unchanged. Public HTTPS payment routes reject unauthenticated access. Dashboard deployment and the live phone measurement run remain pending; the participant was asked to review the new disclosure before any live test.

Pilot 1.2.3 (version code 11) was built locally from the modified working tree. Required NetID is saved atomically with the new trip in a separate payment table and sent through its own idempotent endpoint. Administrator-only reconciliation is independent of research evidence/exports. New trips omit expected duration and record `hourly-v1`; historical scheduling/manifests remain readable. Only AS5384 remains in the pilot test registry, with the original six production provider entries unchanged.

Validation passed: mobile TypeScript; 313 tests across 39 Jest suites; dashboard TypeScript; 20 Playwright browser checks; and 51 backend checks with one optional PostgreSQL/RLS check skipped. Tests include payment ownership/deletion/export exclusion, additive SQLite migration, atomic creation, paused/restarted automatic retries, hourly/no-catch-up scheduling and unknown ASN evidence for lookup errors. The packaged APK verifier confirmed public configuration and the Etisalat registry, and rejected the removed NYU registry label. Build logs and the APK/checksum manifest remain local under `build/`.

The first browser attempt was blocked from binding localhost by the sandbox. An approved rerun started the test server; Next.js then exited to display an existing dependency security advisory. The next run completed all 20 checks. No dependency security upgrade was performed here.

At the initial local-build checkpoint, deployment, migration, phone installation and physical tests had not yet run. The later preparation above and the 21 November report supersede those pending items. New deployments must follow [the upgrade guide](uncapped-pilot.md). Remaining acceptance includes closed-app retries, Recents removal, force-stop/reopening, reboot, other manufacturers and real-flight validation. The subsequent lab update remained limited to SkyMeasure's isolated services; unrelated applications and the rollback host were untouched.

## 15 November: ground pilot collected; upload retry fixes

The compatible API is deployed and all 435 expected records reconciled with no missing segments or record versions. A consented AS5384 / TEST Etisalat trip qualified through the normal detector and saved 64 measurements across two segments. Both uncapped M-Lab directions completed (108.98 Mbps down / 87.88 Mbps up). The screen was locked through rotation with USB connected; this is not unplugged/deep-Doze validation. One controlled upload timed out, eight UDP probes had no reply, and three busy probe deadlines were explicitly skipped.

Pilot 1.2.2 adds persisted fair upload opportunities after an old backlog prevented this trip from progressing; the API also validates ground provenance once per bounded batch. Mobile TypeScript and 288 tests passed. See [the dated validation](../history/collector-validation-2026-11-15.md) for exact collection results, final reconciliation, artifact checksum and remaining acceptance. The [current pilot policy](uncapped-pilot.md) defines the account-free UI, mandatory details, private test-ASN gates and traffic behavior.

## 14 November: uncapped pilot 1.2.0 — historical initial deployment block

At this dated checkpoint, the participant-only phone flow, required flight details, AS12 normal admission and uncapped M-Lab implementation were committed and built. Automated checks passed: 282 mobile, 47 backend, 18 browser and seven native library tests; one optional PostgreSQL check was skipped. The configured APK came from a clean source commit. Lab SSH refused port 22 before deployment; the API was healthy but did not yet support the new fields. The authorized phone retained its old pilot. No new physical experiment or live M-Lab run occurred. See [the dated validation and remaining acceptance](../history/collector-validation-2026-11-14.md) and [pilot policy](uncapped-pilot.md).

## 9 November: ASN-only pilot 1.1.5 (historical)

The current detector is `asn-only-v1`: two fresh provider-ASN evaluations qualify selected Wi-Fi, without GPS/SSID admission or automatic GPS sampling. Earlier `network_only`/`gps_supported` confidence labels keep their historical meanings. Allowance remains 300 MiB and the scheduler/upload segment policy remains unchanged.

275 mobile tests, 45 backend tests and 17 dashboard browser tests passed; one optional PostgreSQL test was skipped on the operator’s local run. Two optional private-dataset tests may also skip on a fresh clone. Mobile/dashboard TypeScript, dashboard production build and configured Android pilot/instrumentation assembly passed. The API was deployed with additive manifest compatibility, health/schema checks and unchanged UDP process; Vercel deployment passed. A built instrumentation APK is not a device-test pass.

The new APK was not installed or physically validated because USB debugging was unauthorized. Prior ground tests do not validate the new admission rule. Real-flight ASN coverage, selected-Wi-Fi routing with cellular/captive portals, unplugged endurance, the full Android lifecycle matrix and iOS remain unvalidated. See the [dated review/build record](../experiments/2026-11-09-repository-review.md), [current collection policy](../measurements/flight-collection.md) and [contributor guide](../../CONTRIBUTING.md).

All entries below are dated evidence for their own builds, not a current configuration specification.

## 8 November: collector reliability pilot

See [scheduler policy and record meanings](collector-reliability.md) and the
[dated physical-phone validation](../history/collector-validation-2026-11-08.md). These
checks distinguish automated scheduling tests, forced device idle and actual
unplugged endurance. Older entries below describe their dated builds.

## 2 November: one-Start M-Lab integration

See [automatic M-Lab validation and APK](automatic-mlab.md). New trip policy is
300 MiB, with one automatic Android-library NDT7 pair and combined onboarding
consent. 235 app tests, 40 backend tests and six native client tests pass. A real
phone run reached its download cap and captured a clean upload; a saved-data
replay validates 61.425357 Mbps server TCP throughput. This ground check is not
a real-flight or full automatic background-to-dashboard validation.


## Participant speed tests and supervisor APK — 2026-11-01

- Exposed the existing official `@m-lab/ndt7` 0.1.5 integration on participant Home. Fresh M-Lab publication/data-use consent is required before each run. Account-owned sessions retain the collector version, appear in Sessions, and trigger normal upload after the reference activity releases its gate.
- Leaving Home, backgrounding, cancellation during initialization, and the existing watchdog stop the test. Completed download/upload results use their documented client/server byte counters; partial results retain evidence without reporting a completed speed. The 50 MiB reported threshold per direction remains a best-effort stop, not a hard data cap.
- **202 tests across 31 suites passed**, including real SQLite account isolation and existing measurement regressions. TypeScript passed; edited-file lint had no errors and two pre-existing UI callback warnings. The offline Chromium test exercised the real workers with simulated sockets, not the public M-Lab service.
- Built the configured ARM64 pilot APK, verified its v2 signature, and checked packaged labels/endpoints/architecture. No phone was attached; Google login, live M-Lab measurement, and the new build's phone-to-dashboard path remain pending.
- See [supervisor-pilot.md](supervisor-pilot.md) for the dated artifact, checksum, installation steps and provider limitations. SpeedChecker and Ookla are not enabled in this pilot.

## Lab-server DNS cutover — 2026-10-31

- The API hostname now resolves to `23.235.205.53` on both authoritative nameservers and Google/Cloudflare public resolvers. The lab obtained and installed its own domain certificate; its isolated renewal dry run passed.
- External HTTPS, 1 MiB download, 256 KiB upload, uncompressed probe responses, authentication rejection, CORS, and 20/20 UDP replies passed after issuance. Existing lab services remained active.
- Supabase and Vercel remain unchanged. No database migration or record deletion occurred. The original DigitalOcean server remains running for rollback and is still billable.
- An ARM64 Android update with the lab UDP address and `lab-location-unconfirmed` region was built and its bundled configuration verified. No phone was connected, so installation and a real phone-to-dashboard run remain pending.

See [lab-migration.md](lab-migration.md) for configuration, limitations, and rollback.

## Session loading and variable reference — 2026-10-26

- Added a searchable Measurement guide with current library methods and definitions for every selectable dashboard column. Column choices and definitions share a field catalog; units and statistical formulas reuse the export dictionary.
- The previous dashboard downloaded full session evidence on a 15-second interval under a 30-second deadline. The largest saved session's JSON occupied approximately 17.8 MB in the database. Aggregate checks found a fast health response, no API OOM kill/restart, and no waiting database lock at the time checked; these do not reproduce the user's exact browser/network failure.
- Deployed the readable session view and research-JSON compression to the existing API. Full JSON/CSV exports and stored records remain intact; HTTP measurement payloads remain uncompressed. No database migration was needed.
- On-server measurement of the latest session's 3,273 raw records: compact original JSON **16,706,563 bytes**; readable JSON **6,712,928 bytes**; readable gzip **869,157 bytes**. Database read **1.407 seconds**; projection and compression **0.732 seconds**. These are record-level diagnostics, excluding authentication, session-envelope metadata and browser/network transfer; no raw records were copied off the server.
- Dashboard session requests/downloads allow two minutes, handle timeout errors with retry, keep existing evidence visible after failed refresh, and load original byte dumps only on demand. Completed sessions no longer poll or refetch on window focus/reconnect. Visible list views and partial sessions retain 15-second polling.
- **35 backend tests passed**, one PostgreSQL-only test skipped in the local SQLite run. **10 Playwright tests passed** with sanitized data, including definition coverage, timeout recovery, completed-session polling, retained filters and mobile-width layout. Next.js production build and TypeScript passed. These checks do not replace real signed-in browser validation or assess measurement reliability.

See [dashboard-filters.md](dashboard-filters.md) for use and scope.

## Original delivered source increments — 22 October (historical)

| Area | Implemented behavior |
| --- | --- |
| Participant app | SkyMeasure light theme; Google welcome/consent; Home, Sessions and Account tabs; ten-minute / 100 MiB packet defaults; Advanced settings; owned session results and upload badges; optional Wi-Fi permissions; historical ownerless exports. |
| Authentication and ownership | Supabase browser PKCE with S256, exact callback checks and Keychain storage; offline cached participant identity; API-derived ownership; additive SQLite migration; participant/researcher/admin access; server administrator command; account deletion and identity-deletion worker. |
| Ingestion and research workspace | Immutable closed-session manifests, bounded versioned batches, exact acknowledgements, persistent retry backoff and reconciliation; collection/upload activity gate; Android Headless JS hooks; PostgreSQL indexed fields and JSONB; researcher filters, charts, individual observations, raw evidence and CSV/JSON downloads. |
| Staging preparation | Docker API/UDP/HTTPS proxy, separate deletion worker, environment templates, public mobile configuration generator, Vercel instructions, Frankfurt region labels, and physical-device acceptance procedure. |

The collector libraries, scheduler algorithms and original phone CSV bundle remain in place. Researcher combined CSV is an additional view. No kernel collection was added.

## Executed checks

- **196 mobile/core tests across 30 suites** passed, including existing measurement/export/repository tests and new onboarding, navigation, secure callbacks, offline identity, account scope, headless persisted-state protection, sync acknowledgements, retry backoff and reconciliation tests. Navigation/auth tests use controlled mocks; they do not validate Google itself.
- Mobile TypeScript and ESLint checks passed.
- Android debug and bundled release APK builds passed. Release packaging uses the project's existing development signing setup, not an app-store signing key.
- The bundled app launched on the Android API 36.1 emulator without a JavaScript/runtime crash. Welcome/setup-pending UI was inspected at normal and 200% font size. Accessibility hierarchy includes the Google button label; full TalkBack navigation with signed-in screens remains a physical acceptance item.
- Android registered persisted JobScheduler job 999, with 15-minute minimum cadence, start-on-boot and Headless JS. After confirming the background app process had exited, a forced job created a new process and called `finish` / `jobFinished`; this verifies callback wiring, not authenticated background delivery or real scheduling reliability.
- **34 backend tests passed with SQLite**, with the PostgreSQL-only policy check skipped in that run. The research suite also passed against **local PostgreSQL 17**, **11 research integration tests passed on PostgreSQL**, including denied cross-account operations, participant role escalation, revoked/invalid auth, partial/duplicate/conflicting uploads, deletion, preserved future fields, malformed records and original-dataset round trips.
- PostgreSQL migration enabled RLS. `anon` and `authenticated` could not read account rows even when temporarily granted SELECT inside a rolled-back test transaction. Application access uses FastAPI's validated identity and server-owned role checks.
- Next.js production build and TypeScript passed. Three Playwright browser tests passed: participant denied research navigation, approved researcher inspection/downloads, and narrow-screen sign-in. Browser API data/auth are sanitized fixtures, not a live Supabase deployment.
- The staging Docker image built. Container smoke checks passed for health, HTTP probe response, and disabled legacy ingestion.

## Saved experiment agreement

The original private `2026-10-12-library-ten-minute` JSON was read locally, registered through the API, uploaded in bounded batches, reconciled and exported. Its raw measurement objects remained equal after the round trip. No original private dataset is committed or sent to cloud services by these tests.

| Quantity | Expected | Observed |
| --- | ---: | ---: |
| Measurements | 41 | 41 |
| Stored samples, including baseline observations | 232 | 232 |
| ICMP replies / attempts | 98 / 100 | 98 / 100 |
| UDP replies / attempts | 40 / 40 | 40 / 40 |
| Standalone measurements without samples | 14 | 14 |
| Combined CSV rows | 246 | 246 |

Counts use distinct parent measurement IDs. Combined CSV parent fields repeat on sample rows and must not be summed. Zero RTT and missing RTT are separate cases. Large decimal-string timestamps survive unchanged. Spreadsheet formula prefixes are escaped.

## Pending live acceptance

The initial implementation used an emulator; subsequent physical-phone and server checks are recorded below. Supabase and the Google provider are now configured, and the private backend has a verified database connection. The dashboard deployment and browser Google sign-in checks are recorded below, with user-reported results distinguished from direct checks. **Final research consent, mobile Google sign-in, and the complete physical-phone-to-dashboard path are not validated**.

Follow [setup.md](setup.md) to complete staging and perform locked-screen, Recents removal, connectivity restoration, reboot, force-stop, account switching, expiry/revocation, deletion and TalkBack checks. OS background execution is opportunistic; passing a forced emulator callback is not proof of autonomous retry timing. The full PostgreSQL integration suite was run locally; the hosted Supabase connection/migration checks below do not replace it with real Google users. iOS background behavior is unvalidated.

The existing React Native toolchain has npm audit advisories that require a separate upgrade assessment before a public production release. This increment preserves the current measurement-tested React Native version rather than silently upgrading it. The dashboard dependency install reported no advisories at installation time. No store publication or production readiness claim is made here.

## Physical-phone smoke check — 2026-10-22–23

- Updated a Samsung Galaxy A34 (SM-A346E), Android 13, using `adb install -r` and the bundled ARM64 release APK. No uninstall or app-data clearing was performed; no collection service was active before the update.
- Built the app and instrumentation APK successfully after quarantining one corrupted local Gradle transform cache entry.
- Updated `AppLaunchTest` to expect the SkyMeasure Google welcome screen instead of the retired prototype heading. Ran `AppLaunchTest` and `LibraryProbeTest` on the phone: **5 tests passed**.
- The library checks cover IPv4/IPv6 loopback ICMP header/payload bytes, loopback UDP traceroute library results, error-field interpretation, and ICMP cancellation followed by another probe. They do not establish Internet-path reliability or test the React Native UDP echo service.
- Inspected the physical screen and accessibility hierarchy: welcome content rendered, Google sign-in was disabled, and the staging-setup explanation appeared. The app remained open without starting a measurement session.
- Confirmed persisted BackgroundFetch JobScheduler job 999 with a 15-minute interval. Registration alone does not establish that authenticated uploads run in the background.
- Public Supabase/API configuration remains empty. No account was created, no new session was collected, and no phone-to-dashboard upload was tested. Historical session contents were not audited during this smoke check.

## London pilot server preparation — 2026-10-23

- Confirmed the purchased Basic Droplet reports `lon1` from DigitalOcean metadata, Ubuntu 24.04, 961 MiB usable RAM and a roughly 25-GB disk. Installed Docker Engine/Compose and a persistent one-GiB host swap file (`swappiness=10`).
- Copied only backend/deployment source and the measurement dictionary; original private experiments and local credentials were excluded. Validated the merged base/small Compose configuration and built one shared image on the server.
- Started only `api` and `udp`, with one API worker, concurrency 16, bounded logs and memory limits. Container swap is disabled to avoid silently relying on disk-backed memory during measurements. The API is bound to host `127.0.0.1:8000`; UDP is published on 9876. HTTPS proxy and identity-deletion worker remain stopped pending configuration.
- HTTP health returned `{"status":"ok","region":"lon1"}`. Real server-loopback requests downloaded exactly one MiB and acknowledged exactly one MiB uploaded. These transfers do not validate an Internet HTTP path.
- From the Mac, **5/5 UDP probes** returned their exact 128-byte payload from the server. Public TCP port 8000 was not reachable. This is one short Mac-to-server check, not a phone or reliability experiment. DigitalOcean Cloud Firewall settings were not inspected through its control plane.
- **20 existing HTTP/UDP backend tests passed** inside a temporary container on the host. An unauthenticated profile request returned 401; legacy ingestion returned 404. No account or research database was provisioned.
- An idle snapshot after tests showed about 65 MiB for the API, 17 MiB for UDP, 482 MiB host memory available and zero swap usage. This is not a concurrent-load capacity result. Monitor server saturation/restarts alongside future measurements.
- The mobile configuration generator now requires `SKYMEASURE_PROBE_REGION`. Temporary-fixture checks confirmed `lon1` is written and missing/invalid regions are rejected without overwriting output; Node-compatible script lint passed. No participant build was reconfigured or installed during this server preparation.

## Hosted Supabase database connection — 2026-10-23

- Verified the project's public auth settings: Google provider enabled and public signup allowed. This does not establish that a real user can complete OAuth or that every redirect is configured correctly.
- After the user updated their password locally, authenticated successfully to the London session pooler. Obtained the public CA from the download URL in Supabase Studio's official source; certificate-chain and hostname verification then succeeded with `sslmode=verify-full`.
- Provisioned `skymeasure_api` with a generated, separately stored password and no superuser, create-database, create-role, replication or bypass-RLS privileges. It owns only the dedicated `skymeasure` schema and its application tables. It is not granted to browser roles. The project's `postgres` administrator can manage this role; the backend has no administrator password.
- Created `sky_accounts`, `sky_sessions`, `sky_records` and `sky_samples` using the existing SQLAlchemy models in one transaction, with RLS enabled and direct table grants revoked from PUBLIC, anon and authenticated. Browser roles also have no USAGE on the private schema. As table owner, the backend relies on FastAPI for per-account authorization; RLS does not independently constrain its own queries.
- Transferred only runtime credentials and the public CA to the London host over SSH; mounted the CA read-only and recreated only the API service. A real connection from that container confirmed verified TLS, `current_user=skymeasure_api`, `current_schema=skymeasure`, four protected tables and zero research rows.
- Missing and deliberately invalid bearer tokens both returned HTTP 401 from the running API. Health remained `ok` with region `lon1`. No user or measurement records were inserted, no real-account ingestion was exercised and no historical private datasets were uploaded.
- Credential files are ignored by Git and restricted to owner access. No credential values are included in this record. The account-deletion worker remains stopped because its separate service-role credential is not configured. Public HTTPS and the dashboard remain pending.

## Public HTTPS activation — 2026-10-24

- Verified that GoDaddy-managed `api.hailemariam.com` resolves to the London Droplet. Set `API_DOMAIN` in the protected runtime environment and started only the Caddy proxy; the API and UDP containers were not recreated.
- Caddy obtained a publicly trusted certificate. The Mac validated its certificate chain and hostname without bypassing verification; the observed certificate expires on 2027-01-21 UTC. Caddy persists certificate state for automatic renewal. Public HTTP returned a 308 redirect to the matching HTTPS URL.
- `https://api.hailemariam.com/health` returned HTTP 200 with `status=ok` and `region=lon1`. The HTTPS ping returned `pong`. A real Mac-to-server download contained exactly 1 MiB and remained uncompressed even when the request advertised gzip/Brotli support; a 1 MiB upload acknowledged exactly 1 MiB.
- The public profile endpoint returned 401 for both missing and deliberately invalid bearer tokens. Disabled legacy ingestion returned 404. These checks do not validate successful Google authentication or account-owned ingestion.
- The existing public UDP endpoint returned **5/5 exact 128-byte replies** from `142.93.34.57:9876`. This short check does not establish phone or long-run reliability.
- All three services remained running, with the API healthy. A snapshot showed approximately 96 MiB API, 13 MiB proxy and 11 MiB UDP memory usage. The internal API port remains published only on host loopback. Public TCP 80/443 and UDP 9876 were reachable, but the DigitalOcean firewall rule set was not inspected through its control plane.
- Updated only public endpoint values in the Mac's ignored runtime/mobile/dashboard environment files. No mobile rebuild, account creation, historical-data upload or dashboard deployment was performed. The identity-deletion worker still awaits its server-only credential.

## Vercel dashboard and first administrator — 2026-10-25

- The user deployed the dashboard from the feature branch. Initial public checks found Vercel 404 responses; after correcting build settings and redeploying, the stable URL `https://capstone-backend-henna.vercel.app/` returned HTTP 200. Preview URLs required Vercel authentication and were not inspected beyond that access boundary.
- Added only the stable dashboard origin to the API's existing CORS allowlist and recreated only the API container. An external OPTIONS request to `/api/v2/profile` returned 200 with that exact allowed origin and Authorization header support. The public health endpoint also returned 200 with `region=lon1`. CORS does not grant researcher authorization.
- Inspected the public page bundle after the user reported a setup-pending message: all three required public service settings were absent. After the user configured Vercel environment values and rebuilt, verified the expected Supabase URL, publishable key and API URL in the new bundle. No private credentials were read or added to browser code.
- A public Supabase authorization request confirmed the Google redirect targets the project's Supabase `/auth/v1/callback`. The user corrected Google's redirect registration and reported successful Google sign-in. This was user-confirmed browser authentication, not an automated physical-phone test.
- With explicit user authorization and the supplied Auth user UUID, ran the existing server-side `manage admin` command. A separate read-only database query verified that the specified account has role `administrator` and is not deleted. Personal identity details and the UUID are intentionally omitted here. The signed-in administrator dashboard itself has not yet been independently inspected.
- No measurement sessions were created or uploaded by these checks. Mobile configuration/rebuild, real phone uploads, background retry scenarios, hosted account-isolation tests and identity deletion remain pending. No original private dataset was uploaded.

## UI previews

The dashboard images use synthetic browser-test records; the Android image shows the actual bundled app with staging configuration pending.

- [Android welcome](previews/android-welcome.png)
- [Research overview](previews/research-overview.png)
- [Session evidence](previews/session-detail.png)


## 22 November 2026 — Start/upload handoff

See the [dated upload validation](../history/upload-validation-2026-11-22.md) for cancellation, adaptive retry batches, completion-query checks, phone installation and partial overnight-trip evidence.


## Trip workspace and protected history reset — 2026-11-23

See [the dated validation report](../history/workspace-validation-2026-11-23.md) for deployed performance before cleanup, restore-verified archives, preserved identity/access, replay guards, browser tests and the supervisor APK. This work leaves collection methods and scheduling unchanged.
