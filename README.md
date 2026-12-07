# SkyMeasure

SkyMeasure is an Android research pilot for crowdsourced in-flight network measurements on unrooted phones. The participant app uses React Native and TypeScript; an authenticated FastAPI service stores research evidence in Supabase PostgreSQL, and a Next.js dashboard lets approved researchers inspect and export it. Android ships first; iOS device and background behavior are not validated.

**Review this branch:** [feature/configurable-rounds](https://github.com/HailemariamMersha/capstone/tree/feature/configurable-rounds). The repository's `main` branch contains an earlier collector. The repository is public; access to the [research dashboard](https://capstone-backend-henna.vercel.app/) still requires a researcher role.

**Reviewing the submission?** Start with [SUBMISSION.md](SUBMISSION.md) for the reading order, reproducibility commands, latest ground results and remaining validation gaps. The paper is a frozen progress report through 16 November, not a December evaluation.

**Joining the work?** Follow [CONTRIBUTING.md](CONTRIBUTING.md) for the correct branch, local setup without cloud credentials, tests, Android builds and the contribution workflow. The [architecture/source map](docs/architecture.md) shows where each part lives.

## Participant and researcher flow

Participants review the study and M-Lab publication disclosure, enter required NYU NetID, flight number and route, and tap **Start trip**. Supabase anonymous authentication supplies a pseudonymous installation identity without an email/password screen. There are no Google/researcher controls on the phone; existing identities retain ownership and only the researcher website uses Google sign-in. Records save to account-owned OP-SQLite before upload. Identity reset never reassigns old records.

The current detector, **`asn-only-v1`**, qualifies selected Wi-Fi using two fresh matching provider-ASN evaluations at least thirty seconds apart. GPS and airline SSIDs do not qualify it; automatic trips do not sample GPS. A provider match can occur on the ground and **does not prove that a phone is airborne**. Unknown lookups cannot initially qualify; outages on the same previously qualified Wi-Fi retain probe evidence. A fresh nonmatching ASN pauses collection. The private pilot additionally accepts AS5384 as TEST Etisalat through this same detector; those trips are permanently labelled ground tests and excluded from flight totals by default. Non-pilot builds retain the six-provider list. See the [current collection policy](docs/measurements/flight-collection.md).

One continuous trip contains approximately fifteen-minute closed chunks. Chunks finish bounded in-flight work; closure does not cancel probes or force an upload pause. Idle upload steps retain trip budgets and detector state. The dashboard groups received segments, displays missing/reconciled evidence and dynamic measurement summaries, and offers filters, variable explanations, raw JSON and combined measurement/sample CSV. A received segment reports the phone's last state, not whether it is currently online.

```mermaid
flowchart LR
  P[Android participant app] --> L[(Local OP-SQLite)]
  P -->|active probes| N[Targets and lab probe services]
  P -->|identity and tokens| A[Supabase Auth]
  L -->|closed segments over HTTPS| F[FastAPI on isolated lab services]
  F --> D[(Supabase PostgreSQL / JSONB)]
  W[Next.js dashboard on Vercel] -->|researcher token| F
  P -->|consented configured NDT7 windows| M[M-Lab public measurement platform]
```

The API and UDP service run in isolated services on a shared lab server. Its probe region is `us-ashburn`, based on the supplied IPinfo lookup for Ashburn, Virginia, US (AS54641 InMotion Hosting). This is IP-geolocation evidence, not a verified facility address. See the [location record](docs/skymeasure/lab-migration.md#location-update--7-december-2026). Historical measurements retain their original labels. The DigitalOcean host is retained for rollback.

## Measurements and implementation

| Measurement | Current implementation | Interpretation |
| --- | --- | --- |
| ICMP RTT, jitter and loss | `icmpenguin` through a thin Android adapter | Individual library probe responses; not full packet capture |
| Traceroute | `icmpenguin`, twenty-hop default | Per-hop probe evidence; library response labels have documented limitations |
| TCP connection duration | `react-native-tcp-socket` | Connection callback duration; no custom kernel `TCP_INFO` collection |
| UDP echo RTT, jitter and loss | `react-native-udp` with bounded controlled echo server | Per-probe application datagrams; timeout does not prove a library limitation |
| CDN object comparison | OkHttp 4.12.0 through selected-Wi-Fi adapter | Same jQuery object from five providers; DNS/TCP/TLS/header/body/total phases, bytes and hash; not capacity |
| DNS resolver discovery | Android LinkProperties + NextDNS through OkHttp | Configured vs observed recursive resolver; not DNS RTT |
| Historical controlled download/upload | RNFS / fetch; retained for old records and tooling | Not scheduled in new paper-suite trips |
| M-Lab NDT7 benchmark | Pinned patched `ndt7-client-android` library | Configured exclusive windows; two first-hour opportunities then hourly, with a linked second-pair exception and sixteen pairs per rolling day; no M-Lab byte cap; partial results are separate |
| Network and device context | NetInfo, device-info, server GeoLite2-ASN, cached PTR, Android Wi-Fi binding adapter | Availability varies; context is not a fresh reading per packet |

Automatic trips schedule minute-level ICMP/UDP/TCP, five staggered traceroutes and five CDN fetches per fifteen-minute round, resolver discovery, a separate fixed-IP ICMP/TCP control and configured M-Lab windows. New trips omit controlled upload/download pairs. See the [paper-suite policy and exact requests](docs/measurements/paper-suite.md). HTTP RTT and loaded-latency implementations remain available in collector tooling; loaded-latency tests are off in automatic trips. [Scheduling and health](docs/skymeasure/collector-reliability.md) explains deadlines, gaps, failures and cancellations. New collection uses a versioned round plan with an admitted exclusive M-Lab window. Planned light exclusions are shown separately from unexpected gaps. Closed chunks and idle upload steps have independent lifecycles.

The default M-Lab profile is **hourly**: windows near minutes 13 and 43, then hourly after the second pair (rounds 0, 2, 6, 10…). The second pair requires the same trip’s recorded first attempt and at least 30 minutes since its start; other starts retain a 55-minute minimum. At most sixteen pairs per rolling day apply across trips. Tests run their normal time-based phases without application byte caps. The shared installation ledger reports observed payload and preserves orphaned frequency slots; Settings → M-Lab diagnostics explains decisions. Ground tests share frequency guards. See [the current policy](docs/skymeasure/hourly-mlab.md). Other 60/20/20 MiB CDN, diagnostic and live-upload allocations remain separate.

Edit [src/config/suite.json](src/config/suite.json), run `npm run suite:check`, and rebuild to change the suite. The phone, generated Android registry and Mac harness use the same source; each trip freezes its resolved configuration and SHA-256. See [all defaults and bounds](docs/skymeasure/suite-config.md), [the current measurement policy](docs/measurements/paper-suite.md), and [early-pair release validation](docs/skymeasure/collector-validation-2026-11-30-early-pair.md).

React Native Paper/Navigation provide the UI, Keychain stores tokens, background-actions runs the visible foreground task, and background-fetch offers opportunistic closed-session retries. Custom Android code selects/binds Wi-Fi and exposes library results; it is distinct from an application-owned packet engine. The historical custom engine is preserved on `experiment/custom-packet-engine`; see the [library/native comparison](docs/library-packet-comparison.md). Exact dependency versions are pinned in package manifests and the Android NDT7 source.

## Latest paired ground result — 6 December 2026

The five-hour phone/Mac run completed, and all **21 phone segments and 6,639 expected record versions reconciled**. All 100 CDN fetches, 100 traceroutes and twenty resolver observations completed on each device. The phone completed five M-Lab pairs; a sixth opportunity was skipped by the rolling count guard. Individual probe loss remains distinct from measurement success.

| Observation | Android | Mac reference |
| --- | ---: | ---: |
| Primary ICMP replies | 2,897/2,900 | 2,873/2,880 |
| UDP replies | 5,847/5,880 | 5,812/5,860 |
| Fixed-IP ICMP replies | 199/200 | 198/200 |
| Fixed-IP TCP median | 291.3 ms | 201.9 ms |

The earlier final-UDP-packet loss pattern did not recur, but **79 eligible paired UDP bursts still showed a median +72.4 ms phone difference**. This is unexplained, not proof of library error or flight accuracy. Concurrent tests share the link; primary domain destinations differ. See the [methods, complete results and limitations](docs/skymeasure/paired-validation-2026-12-06.md) and [sanitized aggregate](docs/skymeasure/data/paired-validation-2026-12-06.json). Private original exports remain outside Git.

## Earlier paired comparison — 27 November 2026

A three-hour **macOS light-probe reference** ran alongside a roughly three-hour-fifteen-minute Android **ground test**. This is an initial comparison between devices and methods, not packet-level ground truth or flight validation.

![UDP ground comparison: 46 matched rounds. Phone mean burst median RTT 286.5 ms versus Mac 206.1 ms; recorded non-response 3.48% versus 0.76%. ICMP and TCP are unavailable for agreement because destination IPs differed.](docs/skymeasure/figures/paired-validation-2026-11-27.png)

| Conservative matched UDP subset | Android app | Mac reference |
| --- | ---: | ---: |
| Mean of 46 burst median RTTs | 286.5 ms | 206.1 ms |
| Recorded probes without a reply | 32/920 (3.48%) | 7/920 (0.76%) |

Pairs require the same destination IP/port, starts within 45 seconds and matching recorded egress context; known overlapping tests and upload pauses are excluded. The observed **+80.4 ms mean phone excess** needs investigation and does not establish a library error. **ICMP and TCP had zero eligible pairs:** the devices resolved `google.com` to different IPs, so their timings cannot establish agreement here.

The full phone trip reconciled **14/14 segments and 4,209/4,209 expected record versions**, finishing uploads **25.6 minutes after Stop**. The new suite adds a separately labelled identical-IP ICMP/TCP control. Primary google.com series remain unchanged. UDP callback-versus-network timing and physical background validation remain research tasks; this historical run is not evidence that the new changes passed those checks. See the [dated report, methods and limitations](docs/skymeasure/paired-validation-2026-11-27.md), [sanitized aggregate data](docs/skymeasure/data/paired-validation-2026-11-27.json) and [reproducible plotting command](docs/skymeasure/paired-validation-2026-11-27.md#reproduce-the-figure).

Research exports include a [protocol ZIP bundle](docs/measurements/protocol-bundles.md), with target-separated ICMP/TCP JSONL, all nested probes/hops, ledger/window evidence and file hashes. Optional raw sidecars retain library callbacks. Existing JSON and CSV exports remain available.

## Run and review

Use Node 22.13+ (including Node SQLite support) for shared-code checks. Android builds additionally need the React Native Android toolchain; physical checks need a USB-debugging phone. Contributors can run collector, backend and dashboard tests without live research credentials; see [the contributor guide](CONTRIBUTING.md).

```sh
npm ci
npm run typecheck
npm test -- --runInBand --watchman=false
```

For a configured pilot APK, copy `.env.skymeasure.example` to `.env.skymeasure.local` and supply **public application configuration only**, then run:

```sh
npm run android:pilot
```

The builder reads the local file, uses private pilot configuration and its retained enrollment callback, verifies configuration inside the APK and restores the sanitized tracked configuration. Outputs and the build manifest are under `build/pilot/current/`. The APK currently uses the standard development signing key; use it for supervised testing, not a public production release. Share the APK; JSON exports and build manifests are researcher evidence, not install dependencies. `npm start` and `npm run android` support development with separately configured public settings; never commit those local settings.

Backend setup and validation:

```sh
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
backend/.venv/bin/python -m pytest backend/tests -q
```

Configure server-only environment inputs using [the setup guide](docs/skymeasure/setup.md). Run locally with `backend/.venv/bin/python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000`. Legacy shared-token ingestion is restricted to explicit local development mode; staging uses authenticated `/api/v2` ownership and researcher authorization.

Dashboard:

```sh
npm ci --prefix dashboard
# Copy dashboard/.env.example to dashboard/.env.local and configure public endpoints.
npm run dev --prefix dashboard
npm run typecheck --prefix dashboard
npm test --prefix dashboard
```

Offline analysis of an existing complete session JSON (original exports remain unchanged):

```sh
npm run measurements:analyze -- --input /path/to/session.json --out /path/to/new-analysis
```

For independent terminal checks, see [the baseline validation guide](docs/measurements/validation.md). `npm run baseline:test` runs offline fixtures. Paired phone/computer runs now default to the full suite on the shared connection; add `--accept-mlab` for NDT7. `--paired-suite light` retains the earlier light-only behavior used in the dated comparison above. Full paired runs label shared load and retain an additional overlap-marked comparison alongside the overlap-excluded subset. Runs save private raw evidence, per-protocol CSVs, sanity checks, a readable report and SHA-256 manifest under `build/baseline/`. Verify a finished bundle with `npm run baseline:verify -- --input <run-directory>`. An initial paired comparison is documented above; same-device/packet-level accuracy validation remains pending. Terminal evidence stays separate from participant records.

Start with the [measurement guide](docs/measurements/guide.md), [column dictionary](docs/measurements/columns.md) and [combined CSV guide](docs/skymeasure/combined-csv.md). Blank values mean unavailable or inapplicable, not zero. Parent values repeated across sample rows must not be summed repeatedly. Regenerate shared documentation with `npm run measurements:docs` and `npm run skymeasure:docs`.

To share individual test evidence with a supervisor, use `npm run baseline:package -- --app <complete-trip.json> --mac <sealed-run-directory> --out <new-directory>`. It creates separate app/Mac JSON files with retained probes/hops, callbacks and embedded terminal output, plus a private ZIP and counts toward fifteen executions per target. See [the supervisor evidence guide](docs/measurements/supervisor-evidence.md). It packages existing records without launching additional tests.

## Repository map and validation status

| Path | Contents |
| --- | --- |
| `src/`, `App.tsx` | Participant UI, authentication, trip runtime, collector, storage and sync |
| `android/`, `ios/` | Platform projects; Android adapters and NDT7 integration; iOS scaffold |
| `backend/` | FastAPI probes, UDP service, ingestion, authorization, research queries and exports |
| `dashboard/` | Researcher workspace and browser tests |
| `scripts/`, `patches/` | Build/configuration tools, analysis dictionary and owned dependency patches |
| `__tests__/`, `backend/tests/` | Collector, privacy, ownership, upload and analysis tests |
| `deploy/` | Deployment templates and isolated lab-service tooling |
| `docs/` | [Reading map](docs/README.md), current policies and dated experiment evidence |
| `paper/` | [Progress report sources](paper/README.md), sanitized plotting data and figures; frozen evidence through 16 November 2026 |

Automated checks and dated physical ground tests support implementation behavior. They do not establish airborne detection accuracy, captive-Wi-Fi routing for every protocol, unplugged endurance across manufacturers, or iOS support. Public recruitment still requires protected enrollment, approved study text and completed identity-deletion operations. See [validation](docs/skymeasure/validation.md) and dated [experiment records](docs/experiments/).

Private runtime configuration, raw participant datasets, generated APKs and local presentation outputs stay outside source control. See [SECURITY.md](SECURITY.md) before sharing logs or evidence. Historical documents preserve prior policies and custom-engine experiments; the current policy and dependency manifests take precedence for new builds.

### Historical pilot 1.2.6 (23 November 2026)

Pilot 1.2.6 requires NYU NetID and flight/route details, omits expected duration, and uses hourly controlled transfers after the first pair at five minutes. NetIDs live in a separate administrator-only payment mapping, excluded from research measurement exports. AS5384 (TEST Etisalat) is the sole pilot test ASN; the six satellite providers remain unchanged and AS12 no longer qualifies. Uploads retry automatically, including while the app stays open, and the manual Retry button remains. Start safely interrupts an upload without waiting for the backlog; timed-out record batches are retried with a smaller persisted batch limit. See [upgrade and payment access](docs/skymeasure/uncapped-pilot.md) before installing the new APK; deploy the additive backend migration first.

The researcher workspace now uses compact trip lists, whole-trip timelines, separate network/collector-health views and paginated evidence. See [the workspace guide](docs/skymeasure/trip-workspace.md) and [protected history maintenance](docs/skymeasure/history-maintenance.md). The staging reset preserves identities and researcher access; it does not change measurement scheduling or introduce a new upload policy.

Pilot 1.2.6 adds gzip/200-record synchronization, durable manifest receipts, a post-Stop foreground upload phase, ten-second probe grace at segment boundaries and separate interruption counts. New controlled downloads use 500,000 bytes with a 45-second ceiling; historical configurations remain unchanged. See the [delivery policy and validation](docs/skymeasure/upload-validation-2026-11-23.md) for tested behavior and remaining device checks.

### Historical pilot 1.3.0 (25 November 2026)

That build uses `paper-core-v1`: fixed-IP and domain traceroutes, DNS resolver discovery, identical-object CDN phase timing and existing minute probes/M-Lab. Controlled transfer pairs are disabled. Target scheduling, reservations and order persist across upload segments. Existing users review updated third-party disclosure; historical consent/manifests remain uploadable. Backend changes are additive JSON fields, with no new tables. See [the suite guide](docs/measurements/paper-suite.md) and [validation status](docs/skymeasure/paper-suite-validation-2026-11-25.md).
