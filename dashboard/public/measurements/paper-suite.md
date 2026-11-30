# Paper-core-v2 collection

New trips use the bundled [suite configuration](https://github.com/HailemariamMersha/capstone/blob/feature/configurable-rounds/docs/skymeasure/suite-config.md), configuration 4, policy `flight-paper-core-2026-11-30-early-hourly` and consent `skymeasure-paper-core-2026-11-30-early-hourly`. Historical [paper-core-v1](paper-suite-v1.md) records retain their original schedule, one-pair policy and interpretation. Configuration changes apply only to new trips.

## Measurements and targets

| Family | Collection | Interpretation |
| --- | --- | --- |
| ICMP | Ten 64-byte echoes per minute to google.com, through icmpenguin | Individual replies/timeouts, RTT, median/p95 and adjacent-difference variation; not one-way delay |
| TCP | One connection per minute to google.com:443 using react-native-tcp-socket | Resolution/dispatch/connect/callback duration, not isolated SYN RTT or TLS timing |
| UDP | Twenty correlated 128-byte echoes per minute using react-native-udp and the research server | Application callback RTT and recorded non-response; not kernel timestamps |
| Fixed-IP control | Same ICMP burst and TCP connection to 142.250.190.238 once per round | Separate targetRole=fixed_control; primary and control medians must not be pooled |
| Traceroute | Five targets through icmpenguin, twenty hops, three probes per hop | Facebook uses ICMP in this suite; the other four use UDP. Missing replies do not prove a broken path |
| CDN fetch | Same 89,501-byte, SHA-256-verified jQuery object from five providers, using OkHttp | DNS/TCP/TLS/header/body/total observations and cache headers; completion time is not capacity |
| Resolver | Android-configured resolver addresses and a fresh NextDNS hostname | Observed recursive resolver, not a DNS RTT benchmark |
| M-Lab NDT7 | Download/upload pair during admitted exclusive windows | Successful endpoint goodput; partial rates are separate from completed speed results |

Every attempt retains its actual timing and available destination. Hostname resolution may differ between devices, so primary timing series alone do not establish agreement. Pair fixed controls only after checking IP/port, temporal alignment, clock evidence and network context. The fixed address is an observed destination, not a guarantee of geographic location or physical server identity.

## Independent rounds, chunks and uploads

Rounds begin at first qualification and retain their original time grid across pauses and chunks. ICMP/UDP/TCP are minute-level; resolver discovery is at +0:30; traceroutes at +1,+3,+5,+7,+9; CDN fetches at +2,+4,+6,+8,+10; fixed controls at +11 minutes. Target order rotates between rounds. Late opportunities expire without catch-up bursts.

Measurements become durable immediately in SQLite with their queue versions. Approximately fifteen-minute chunks close after bounded in-flight work finishes; chunk closure does not cancel a transfer or impose a fixed upload pause. Uploads send older closed chunks through resumable request steps in actual idle gaps. The tail still contains light probes. A historical twelve-second upload does not guarantee queue stability under slower links or retries.

Live requests use gzip where useful, up to 200 records and a 512 KiB decoded target, cached immutable manifests and durable acknowledgements. Request steps need at least ten seconds of headroom, take at most fifteen seconds, and retain a two-second guard. Native OkHttp completion/cancellation is awaited before probes resume. A received response settles known application body bytes; uncertain dispatched work retains its reservation. Retry-After and backoff survive reopening. Stop hands the foreground service to the existing post-trip drain; force-stop requires reopening.

## Exclusive M-Lab window

The first and each profile-designated round can reserve +12:30 through +14:00. Eligibility is recorded before guards remove conflicting light opportunities. If quota, routing or authorization prevents admission, the round remains normal. Once admitted, the whole window is held even if the test finishes early or discovery rejects it. Passive detector ticks, battery checks and local writes continue; other SkyMeasure network requests wait.

Launch jitter is 0–15 seconds inside the reservation. The native test keeps a sixty-second watchdog and leaves a ten-second cleanup allowance. A test that cannot fit is not started. Confirmed transport cleanup is required before resuming work. An overrun is recorded explicitly, not relabelled as a normal planned pause.

Ordinary full deadlines determine pre-window guards. Defaults exclude two ICMP bursts, one UDP burst and two TCP attempts. These are planned opportunities, not packet samples. No fake failures, zero RTTs or per-probe displaced rows are created for those exclusions. Actual execution timestamps remain available. An unexplained process/clock gap is still a gap even inside a reservation.

The current default is hourly: windows in rounds 0, 2, 6, 10…; the same-trip second pair can start after 30 minutes, with at least 55 minutes for other pair starts and at most sixteen pairs per rolling day across trips. No application byte cap or byte-based refusal applies to native, browser-reference or terminal M-Lab tests. The frequency ledger records observed payload without estimates, preserves orphan slots until rolling expiry, and exposes decisions in diagnostics and exports. Spread4 remains available as a fallback. Historical byte-limited configurations retain their original interpretation. See [hourly M-Lab](https://github.com/HailemariamMersha/capstone/blob/feature/configurable-rounds/docs/skymeasure/hourly-mlab.md).

## Evidence, exports and limits

A complete resolved suite snapshot, config version and canonical SHA-256 appear in trip and segment configuration. Primary/fixed targetRole, per-direction M-Lab UUID when supplied, raw headers, parsed conservative cache observations and null-versus-zero semantics remain explicit. Mixed cache statuses stay UNKNOWN; header codes do not prove cities. Resolver availability reasons are cleared when a valid address is present.

The dashboard shades planned M-Lab windows separately from collector gaps and upload intervals. schedule-windows.csv joins round-plan/lifecycle evidence by window ID; it reports reservations and their status without adding measurement rows. Failed, interrupted, skipped and successful attempts retain distinct meanings. Combined CSV repeats parent context for samples; aggregate parent counts once. The [dictionary](columns.md) and original JSON remain authoritative.

ASN is the admission criterion. VPN presence itself does not reject Start. Route changes clear cached identity and require requalification. The selected direct Wi-Fi or verified VPN-over-Wi-Fi route is used consistently; an unverifiable underlying route is unavailable, with no cellular fallback. A matching ASN is network evidence, not proof of flight. Private test-ASN provenance remains permanent. Coordinates, GPS sampling, client kernel TCP state and unrelated user traffic capture are not introduced.

Existing per-trip allocations remain 60 MiB CDN content, 20 MiB diagnostic/context payloads and 20 MiB live record uploads. M-Lab uses shared rolling count/spacing guards with no byte allowance. Controlled fixed-size uploads/downloads, HTTP RTT and loaded-latency tests are not part of automatic trips.
