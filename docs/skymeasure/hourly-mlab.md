# Hourly M-Lab and frequency diagnostics

Pilot 1.4.1 uses configuration 3, policy `flight-paper-core-2026-11-30-hourly` and renewed hourly consent. It schedules M-Lab in rounds 0, 4, 8… at +12:30–14:00. Native NDT7 runs approximately ten seconds each way; a sixty-second watchdog and the window cleanup deadline bound stuck work. There is no application M-Lab byte ceiling in the Android, WebView reference or terminal wrapper. Queue, control-message and transcript bounds protect memory and do not cap accumulated test payload.

Admission uses shared installation history: 55-minute minimum spacing, sixteen pair slots per rolling 24 hours and the existing 36-direction safeguard. Ground and participant trips share these guards. It is an hourly opportunity, not a promise that a server will accept each test. M-Lab's external shared-IP limits still apply; rate-limit/no-server outcomes remain visible without immediate same-window retry. This configuration is a study choice, not a claim of external coordination. [M-Lab guidance](https://www.measurementlab.net/kb/test-rate-limits/).

## Why the 30 November run had no M-Lab result

Trip `95ad2a…9326` recorded `QUOTA_BYTES` before dispatch, so no speed measurement exists to recover. Version 1.4.0 migrated legacy starts with unknown consumption as full 2.5 GB charges and reserved the whole remaining byte allowance for pending work. Version 1.4.1 removes both mechanisms. Migration retains start times, count/spacing history and a local backup; any old charge is labelled `legacyChargedBytes`, not measured traffic. It never blocks a new test on byte usage. Existing trip records are not rewritten.

## Frequency ledger

Settings → M-Lab diagnostics reads the local ledger, including entry ID, age, status, migrated/pending markers, expiry and observed download/upload payload. It reports the current reason and next locally eligible time. Native worker progress is checkpointed at most once per second, plus terminal observations. An inactive entry pending for two minutes becomes orphaned; its slot remains until 24 hours after the original start. Native-active work is not orphaned. Clock rollback and malformed storage fail visibly rather than silently clearing history. There is no quota-reset button.

The collector saves snapshots at startup, window admission and completion. Researcher trip details, complete JSON and protocol bundles expose captured snapshots. Captured age is age at that decision, not the export date. Historical trips without snapshots show unavailable details. Slot registration, observed byte updates and completion are separate operations; there are no byte estimates, predictions or settlement credits.

Counters describe application payload. Download client counters count received payload; upload client counters exclude the outstanding WebSocket queue when reported; server receiver counters remain separately labelled. Transport overhead and retransmissions are outside this visibility. Unknown counters stay null and zero remains a valid observed value. Trip summaries and bundles include known-payload totals plus an accounting-completeness flag; a known subtotal is not presented as full consumption. Orphaned last observations are incomplete, never invented totals. The separate CDN, diagnostic/context and live-upload allowances still apply to those activities.

Old consent and policies remain accepted for pending historical uploads. New trips require the new disclosure, explaining hourly tests, potentially substantial consumption and public M-Lab publication. Public participant text still needs study approval.
