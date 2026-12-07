# SkyMeasure submission and reviewer guide

This repository submits an **Android research prototype and its reproducibility materials**. It does not claim verified commercial-flight detection, packet-level accuracy, iOS readiness or Google Play production approval.

## Start here

| Review goal | Entry point |
| --- | --- |
| Product, stack and architecture | [README](README.md), [architecture/source map](docs/architecture.md) |
| Build and join development | [CONTRIBUTING](CONTRIBUTING.md) |
| Current measurement requests, order and configuration | [Paper suite](docs/measurements/paper-suite.md), [configuration dictionary](docs/skymeasure/suite-config.md) |
| Columns, calculations and missing values | [Measurement guide](docs/measurements/guide.md), [column dictionary](docs/measurements/columns.md) |
| What libraries provide and what they do not | [Library/native comparison](docs/library-packet-comparison.md) |
| Latest published paired ground result | [6 December five-hour comparison](docs/skymeasure/paired-validation-2026-12-06.md), [sanitized aggregate](docs/skymeasure/data/paired-validation-2026-12-06.json) |
| Prior comparison with a graph | [27 November comparison](docs/skymeasure/paired-validation-2026-11-27.md) |
| Paper source and frozen evaluation | [Paper README](paper/README.md) |
| Research-data and credential boundaries | [SECURITY](SECURITY.md) |

Use **`feature/configurable-rounds`** for this submission. `main` contains an earlier collector; do not evaluate it as the current implementation. Review the submitted commit SHA alongside the branch, since a branch can advance. [The full documentation map](docs/README.md) separates current policies from dated records.

## Current implementation and its limits

Participants enroll pseudonymously, supply NYU NetID and flight/route details, consent, and press Start. ASN-only qualification controls selected-Wi-Fi collection. The private pilot can qualify a configured test ASN; such data remain ground tests and are excluded from flight summaries. No matching ASN proves an airborne aircraft.

Versioned fifteen-minute round plans coordinate light probes, traceroutes, CDN comparisons, resolver discovery and exclusive M-Lab windows. Durable local storage, independent closed chunks, idle upload steps, idempotent ingestion and grouped dashboard trips preserve evidence and upload state. Measurement results, individual probes, context and raw library callbacks have different granularity; the dictionary explains their joins.

The latest five-hour ground run reconciled 21/21 phone segments and 6,639/6,639 expected record versions. A residual paired UDP RTT difference remains unexplained. Simultaneous Mac and phone traffic is a shared-load reference, not independent capacity ground truth. Cross-manufacturer endurance, real-flight accuracy, same-phone packet validation and iOS execution remain outstanding. Public deployment also requires release signing, service/permission review and approved privacy/enrollment configuration.

**Paper cutoff:** `paper/` is a frozen progress report using evidence through **16 November 2026**. It is not an updated evaluation of the December implementation. Later evidence is documented separately. A final paper revision must update the cohort, figures, text and provenance together before claiming to report the latest results.

## Reproduce software checks without cloud access

Use the pinned lockfiles and the environment versions in [CONTRIBUTING](CONTRIBUTING.md). From the repository root after installing dependencies:

```sh
npm run typecheck
npm test -- --runInBand --watchman=false
npm run baseline:test
backend/.venv/bin/python -m pytest backend/tests -q
npm run typecheck --prefix dashboard
npm test --prefix dashboard
```

The dashboard browser suite needs its documented Playwright setup. Default backend tests use disposable SQLite; PostgreSQL policy checks require a deliberately configured disposable test database. Private-original-data checks may skip when original exports are absent. No live credentials or speed tests are required for the default software suites; passing these suites does not establish physical-phone correctness.

Generated documentation can be reproduced with `npm run measurements:docs`, `npm run suite:docs` and `npm run skymeasure:docs`. Do not edit generated dashboard guide copies directly.

Latest recorded checks: [7 December repository review](docs/submission-checks-2026-12-07.md), including pass counts, optional skips and known warnings.

## Deliverables and private material

Source, pinned dependencies/patches, sanitized fixtures, aggregate results and paper assets belong in Git. Raw exports, APKs, signed bundles, credentials and local evidence stay ignored. A supervisor installs the pilot APK separately; JSON/build manifests are evidence, not installation dependencies. Existing development signing supports pilot continuity only and is not production signing.

Do not delete old measurements to prepare a submission. Do not rewrite historical experiment labels, deploy unrelated shared-server changes or expose production researcher access for a source review. Deployment instructions and public endpoints are documentation, not access credentials.
