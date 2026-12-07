# SkyMeasure software submission

**Canonical branch: `main`.** This submission covers the Android research prototype, backend, researcher dashboard and reproducibility tooling. The matching app source is retained on `feature/skymeasure-participant-dashboard`; the two `experiment/*` branches preserve prior packet-engine work.

The manuscript and final research results will be added later. The former manuscript draft is excluded from this tree and remains recoverable from commit `c896876` (for example, `git show c896876:paper/README.md`). Existing private manuscript deliveries and original measurement evidence remain local and ignored.

## Reviewer reading order

| Review goal | Entry point |
| --- | --- |
| Product and current measurement stack | [README](README.md) |
| Build and contribution workflow | [CONTRIBUTING](CONTRIBUTING.md) |
| Component ownership and source map | [Architecture](docs/architecture.md) |
| Requests, ordering and configurable round plan | [Current suite](docs/measurements/paper-suite.md), [configuration dictionary](docs/skymeasure/suite-config.md) |
| Columns, calculations and missing values | [Measurement guide](docs/measurements/guide.md), [dictionary](docs/measurements/columns.md) |
| Software checks and dated evidence | [Current validation index](docs/skymeasure/validation.md), [history](docs/history/README.md) |
| Data and credential handling | [SECURITY](SECURITY.md) |
| Rights and third-party notices | [LICENSE](LICENSE) |

## Scope and limitations

Participants enroll pseudonymously, supply NYU NetID and flight/route details, consent and press Start. ASN-only qualification controls selected-Wi-Fi collection. The six production provider ASNs are separate from pilot-only AS5384 admission. Test-ASN trips remain ground tests and are excluded from flight summaries; an ASN match alone never proves an airborne aircraft.

Round plans, local storage chunks and upload opportunities have independent lifecycles. Idle uploads do not introduce a fixed segment-boundary pause. The dashboard groups received trip evidence and distinguishes recorded collection state from upload completeness.

The evaluated Android trip path does not include the optional SpeedChecker bridge, non-Android ping fallback, browser NDT7 reference or iOS scaffold. They remain available for future work. Shared-link Mac comparisons are plausibility references, not independent capacity or same-phone packet validation. Real-flight detection accuracy, cross-manufacturer unplugged endurance and iOS background behavior remain unvalidated. Google Play approval and production signing are separate work.

## Reproduce without cloud credentials

Follow [CONTRIBUTING](CONTRIBUTING.md) for pinned dependencies and toolchains. Install root and dashboard packages with `npm ci` in their respective directories, and install backend requirements in its virtual environment. Then run:

```sh
npm run typecheck
npm run lint -- --max-warnings=0
npm test -- --runInBand --watchman=false
npm run baseline:test
npm run suite:check
npm run build --prefix dashboard
npm test --prefix dashboard
backend/.venv/bin/python -m pytest backend/tests -q
```

Playwright requires its documented browser setup. Backend defaults use disposable SQLite; PostgreSQL policy checks require an explicitly configured disposable database. Original-data checks may skip without private inputs. No live credentials or public speed tests are needed for the default software checks.

Generated guides come from `npm run measurements:docs`, `npm run suite:docs` and `npm run skymeasure:docs`. Do not edit generated dashboard copies directly. Record fresh outcomes and optional skips in the current validation index, rather than treating a historical test count as a new result.

## Sharing

The public probe IP and API hostname are intentional endpoint information. Credentials, raw participant exports, captures, local databases and generated APKs remain excluded. Share a pilot APK separately for physical review; JSON and manifests are evidence, not installation dependencies. The retained debug key supports development continuity only. Do not delete evidence, change live service configuration or rewrite history to prepare this submission.
