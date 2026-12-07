# Repository submission checks — 7 December 2026

Scope: repository review on `feature/configurable-rounds`, including the Ashburn label update, submission navigation, sanitized December ground-result summary and generated dashboard guide links. These checks validate software/repository consistency, not physical-phone accuracy, airborne detection or public-release approval.

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test -- --runInBand --watchman=false` | 51 suites; 412 tests passed |
| `npm run baseline:test` | 75 tests passed |
| `backend/.venv/bin/python -m pytest backend/tests -q` | 81 passed; one optional PostgreSQL check skipped; two dependency warnings |
| `npm run typecheck --prefix dashboard` | Passed |
| `npm test --prefix dashboard` | 28 browser tests passed |
| `npm run lint` | Zero errors; seventeen existing warnings |
| `npm run measurements:docs`, `npm run suite:docs`, `npm run skymeasure:docs` | Regenerated successfully |
| Local Markdown file links | No missing targets, treating dashboard public-root URLs as served assets |
| `git diff --check` | Passed |
| Current tracked-tree credential-pattern scan | No candidate matches |
| Reachable Git-history scan | 1,647 blobs scanned; no high-confidence private-key/token patterns or private environment-file path candidates |
| Private evidence/build-output ignore checks | Local configuration, original trip export and delivered PDF remain ignored |

The browser test server initially could not bind to localhost inside the sandbox; rerunning with permission to bind locally passed all 28 tests. Tests use mocked dashboard services, not production participant data. Test-generated `next-env.d.ts` path changes were restored.

Pattern scans are bounded checks, not a guarantee of anonymity or an exhaustive credential audit. The standard public debug signing key is intentionally tracked for development continuity; production signing remains separate. Sanitized aggregate JSON contains no participant IDs, flight text, addresses or raw callbacks. Original evidence was neither deleted nor rewritten. No history rewrite, default-branch change or deployment was part of this cleanup.

The dated five-hour [ground comparison](skymeasure/paired-validation-2026-12-06.md) is separate from these software checks. The [progress paper](../paper/README.md) retains its 16 November evidence cutoff. These repository checks do not constitute a new Android build, phone installation or Google Play submission.
