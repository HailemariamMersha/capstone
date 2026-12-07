# Documentation reading map

Start with the [repository README](../README.md). The configurable round implementation is on `feature/configurable-rounds`; the previous pilot is on `feature/skymeasure-participant-dashboard`; `main` is an older collector.

| Question | Read |
| --- | --- |
| What changed in the current private pilot? | [Configurable rounds, exclusive windows and idle uploads](measurements/paper-suite.md), [all config defaults](skymeasure/suite-config.md) |
| How should a submission reviewer navigate this repository? | [Submission guide](../SUBMISSION.md) |
| How do I join and run checks locally? | [Contributor guide](../CONTRIBUTING.md) |
| Where does each component live? | [Architecture and source map](architecture.md) |
| How does the current trip qualify and collect? | [ASN-only collection policy](measurements/flight-collection.md) |
| When do probes run, and how are gaps/failures recorded? | [Current timing/windows](measurements/paper-suite.md), [historical reliability](skymeasure/collector-reliability.md) |
| What does each column mean? | [Measurement guide](measurements/guide.md), [generated dictionary](measurements/columns.md), [combined CSV](skymeasure/combined-csv.md) |
| What do the libraries expose or omit? | [Library comparison](library-packet-comparison.md), [capability audit](measurements/comparison.md) |
| What is M-Lab and when are runs admitted or skipped? | [Current rolling M-Lab policy](measurements/paper-suite.md), [historical cap experiment](skymeasure/automatic-mlab.md) |
| How do trips, timelines and evidence work? | [Trip workspace](skymeasure/trip-workspace.md), [filters](skymeasure/dashboard-filters.md) |
| How do we back up and clear staging history? | [Protected history maintenance](skymeasure/history-maintenance.md) |
| How do we configure services and accounts? | [Staging setup](skymeasure/setup.md), [rollout and ASN setup](skymeasure/flight-rollout.md) |
| How do we build and recover researcher login? | [Sign-in and verified pilot build](skymeasure/sign-in-recovery.md) |
| How do we compare against terminal tools? | [Independent baseline validation](measurements/validation.md) |
| How do we send per-test app/Mac JSON evidence to a supervisor? | [Private evidence bundles and repetition counts](measurements/supervisor-evidence.md) |
| What did the latest five-hour phone/Mac comparison show? | [6 December ground results and limitations](skymeasure/paired-validation-2026-12-06.md) |
| What did the earlier three-hour phone/Mac comparison show? | [27 November ground results, graph and limitations](skymeasure/paired-validation-2026-11-27.md) |
| Where is the frozen capstone progress report? | [Paper sources and reproduction](../paper/README.md), evidence through 16 November 2026 |
| What was tested? | [Validation](skymeasure/validation.md), dated [experiments](experiments/) |
| What may be shared? | [Repository security/data handling](../SECURITY.md) |

Dated experiment notes, the semester plan, packet-engine documentation and earlier architecture designs are historical evidence. They can describe previous budgets, GPS-supported detection, DigitalOcean hosting or custom packet code that current builds do not use. They are retained to make the research progression reviewable. Do not read an older success as validation of a newer detector or device configuration. Sanitized examples illustrate structures; private original exports remain local.

The shared dictionary source is `scripts/measurements/columns.json`; generate `measurements/columns.md` with `npm run measurements:docs` and refresh dashboard copies with `npm run skymeasure:docs`. Do not edit generated copies directly.
