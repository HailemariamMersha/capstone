# Pinned Android NDT7 fork

Upstream: https://github.com/m-lab/ndt7-client-android
Commit: `3e831b785bf4086fddb8e700458588e39b493cf0`
Upstream library version: 0.2.1. Current SkyMeasure provenance: **0.2.2-skymeasure.5**.
License: Apache-2.0, reproduced in LICENSE. This is a source fork maintained by
SkyMeasure, not an unmodified upstream SDK or an M-Lab-certified client.

The upstream models, WebSocket factory, payload growth and timing utilities are
retained. Downloader, Uploader and the NDTTest coordinator have substantial
lifecycle, timing and accounting modifications. The app module exposes this library to React
Native and binds its OkHttp socket factory **and DNS** to the selected Wi-Fi.
There is no application-owned raw TCP/ICMP measurement implementation here.

Changes relative to the pinned source:

- Current tests are time-based without per-direction or pair byte caps. Duration, watchdog, memory/backpressure and control-message guards remain. Byte observations do not affect admission.

- Modern Android library Gradle configuration; no deprecated Kotlin extensions
  or publishing plugin. OkHttp 4.12.0 and Gson 2.10.1 pinned.
- Added missing receiver `AppInfo` to the server model. Upload Mbps is derived
  from server-received bytes/time, never merely enqueued client bytes. Public
  device validation found a server emitting TCPInfo without AppInfo: use its
  BytesReceived/ElapsedTime fallback with explicit `tcp_info` provenance,
  distinguishing TLS/WebSocket-inclusive throughput from application payload.
- Replaced semaphore/executor lifecycle with sequential, bounded directions.
  Both sockets and Locate discovery can be cancelled. Completion is delivered
  once. The caller waits for worker cleanup before releasing the activity gate.
- Upload starts after the handshake, counts only successful sends, yields under
  backpressure and stops enqueuing on cancellation/close. The 10-second sender
  window closes normally; remote early clean termination is also supported.
- Download counts binary payload bytes only. Text telemetry is bounded to
  64 KiB per direction. Interrupted work remains explicitly incomplete. Clean
  completion requires the closing handshake, not just an initial close frame.
- Locate v2 response bounded to 256 KiB, no redirects, WSS host/path allowlist,
  no signed URLs in result records. Discovery failure is retained; no fallback
  retry burst. Maximum pair watchdog 60 seconds; each direction wait 25 seconds
  including handshake and shutdown grace.
- Frequency guards remain installation-scoped across trips: hourly defaults, at least 55 minutes between pair starts and at most sixteen pairs per rolling day. Orphans retain their slots. Known counters are recorded without byte estimates or byte settlement.
- At most 100 callback records per direction, plus final counters. Dropped
  callback counts are preserved. Server TCP/BBR telemetry is server evidence,
  not handset kernel telemetry. Parsed upstream models can omit future fields.
- Version 3 adds bounded transport diagnostics for WebSocket closing, closed and
  failure callbacks: direction, phase, queued bytes, close code, HTTP status and
  an allowlisted failure category. The bridge retains at most 100 diagnostics
  and records dropped entries, retaining terminal diagnostics when full. It
  never retains exception messages, signed Locate/WebSocket URLs, or peer close
  reasons. These diagnostics explain incomplete directions; they do not change
  completion criteria, throughput calculations or historical provenance.

Maintenance: changes must preserve license and this upstream pin, update this
patch list/version, run `:ndt7:testReleaseUnitTest`, the TypeScript tests and an
Android build. Compare any upstream update explicitly; do not replace sources
without reviewing cancellation, receiver accounting and routing. Mock tests
are not proof of public-service or real-flight measurement accuracy.

## 0.2.2-skymeasure.4 (2026-11-30)

Adds one shared binary-payload budget across download and upload, conservatively charges queued uploads, and retains receive-message overshoot. Installation-scoped quota reservations are persisted by the Android adapter before traffic; unknown interrupted reservations are not refunded. Server ConnectionInfo.UUID and exact socket-open/finish times are promoted without exposing signed Locate URLs. Discovery/server rate-limit outcomes do not retry the same opportunity. The independent sixty-second watchdog and confirmed native cleanup remain. BudgetPolicyTest exercises shared accounting, rolling expiry, clock rollback and orphan reservations.

## 0.2.2-skymeasure.5 (2026-11-30)

Removes direction and shared-pair byte stopping from the SDK. The adapter ledger migrates old charged amounts as historical metadata, checkpoints observed client payload and uses frequency only for admission. The same policy is applied to the browser and terminal references. FrequencyPolicyTest covers rolling guards; MlabLedgerTest covers real JSON persistence, migration, orphans and unknown/zero counters. Native tests stream more than five gigabytes through the downloader with constant memory and verify it waits for normal close. Historical cap records and .4 documentation retain their meaning.
