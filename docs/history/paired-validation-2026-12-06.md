# Five-hour paired ground validation — 6 December 2026

A five-hour Android ground test ran alongside the full macOS reference suite. Both completed. This is a comparison between devices under shared load, **not flight validation or same-device packet ground truth**. The sealed Mac manifest was verified before comparison. This dated result does not prove behavior on other phones, networks or app versions.

## Configuration and delivery

Both used `paper-core-v2`, configuration version 4. The phone qualification anchor differed from the Mac's assumed anchor by about 1.8 seconds. All **21 phone segments and 6,639 expected record versions reconciled**, with **1,145 measurement records, zero failed measurements and zero interruptions**. The Mac recorded 1,140 measurements in twenty segments. The phone's last segment was a roughly five-second tail containing one ICMP burst; segment counts do not imply missing Mac evidence.

| Measurement | Android | Mac reference |
| --- | --- | --- |
| Primary ICMP | 2,897/2,900 replies; median 24.5 ms | 2,873/2,880; 17.2 ms |
| Primary TCP | 289/289 connections; median 33.0 ms | 287/287; 21.4 ms |
| UDP | 5,847/5,880 replies; 0.56% loss; median 276.0 ms | 5,812/5,860; 0.82% loss; 206.8 ms |
| Fixed-IP ICMP | 199/200 replies; median 274.2 ms | 198/200; 256.1 ms |
| Fixed-IP TCP | 20/20; median 291.3 ms | 20/20; 201.9 ms |
| Traceroute | 100/100 reported reaching destination | 100/100 |
| CDN object fetches | 100/100 completed | 100/100 |
| Resolver discovery | 20/20 completed | 20/20 |
| M-Lab executed pairs | 5/5 completed; one opportunity skipped | 6/6 completed |

Zero failed measurement records does not mean zero individual probe loss. Traceroute reachability follows the library's documented semantics. Primary domain probes resolved to different destination addresses; their medians are descriptive, not strict agreement measurements.

## Remaining measurement questions

There were **79 eligible same-target UDP pairs**, with median phone-minus-Mac RTT **72.4 ms** (middle half 66.7–78.0 ms). Pairing requires endpoint/protocol/port agreement, starts within 45 seconds and compatible observed egress context, excluding known heavy-test overlaps. Different public-IP observations excluded many other candidate pairs. A shared campus NAT pool does not establish identical routing, and an exclusion is not proof that physical networks differ.

The previously observed burst-end symptom did not recur: phone packet twenty timed out **4/294** times versus **4/293** on the Mac. No phone fixed-IP TCP connections were in the previous 800–1,500 ms cluster. All Google CDN fetches completed, and no resolver DNS spans were in the previous 2.5–3.5 second cluster. These are observations, not evidence of a causal fix. Same-phone references and bounded server/gateway packet evidence remain necessary to investigate the UDP offset.

## M-Lab, scheduling and uploads

The phone completed two first-hour M-Lab pairs, then three hourly pairs. The final opportunity was skipped with `QUOTA_COUNT`: eleven earlier attempts plus five new attempts filled the sixteen-pair rolling 24-hour guard. It was not a byte-cap refusal or failed network test. The terminal comparison currently displays 5/6 directions when including that skipped opportunity; actual executed-direction success is 5/5.

The five phone pairs recorded **716,226,560 client payload bytes** (716.2 MB decimal; 683.0 MiB), excluding unobserved transport overhead. Download/upload medians were 43.8/53.4 Mbps on the phone versus 89.3/84.2 Mbps over six Mac pairs. Shared-link contention, different server selection and different executed cohorts prevent interpreting these as handset accuracy errors.

Phone scheduling logged 38 measurements more than five seconds late, versus thirteen Mac measurements. Five phone entries are sequential M-Lab upload directions sharing the pair deadline. Maximum phone lateness was fourteen seconds. No `collector_gap` events appeared; the largest heartbeat interval was about 32 seconds. This does not establish unplugged endurance or behavior on other manufacturers.

Received upload logs contain 115 HTTP 200 responses and one opportunity cancellation; median request duration was 3.68 seconds. Identity logs contain 264 received observations, one cancellation and no timeouts. The trip's live-upload counter was approximately 3.48 MB, below its allowance.

The Mac analyser reports 44 errors because numeric epoch timestamps in nested round-event metadata are treated as ISO timestamp strings. Twelve unavailable checks concern focused projections. These are analyser limitations, not 44 failed network probes. Original records were preserved.

## Evidence and reproduction

[Sanitized aggregate JSON](../skymeasure/data/paired-validation-2026-12-06.json) contains counts and input hashes, without participant identifiers, flight text, network addresses or raw callbacks. Original exports and comparison outputs remain private under ignored local directories; repository readers do not need them to build or test the software.

An authorized operator can reproduce a comparison with:

```sh
npm run baseline:compare -- \
  --phone /path/to/private/trip-export.json \
  --baseline /path/to/private/sealed-mac-run \
  --out /path/to/new-private-comparison
```

See [reference methods and clock/overlap limitations](../measurements/validation.md), [per-test evidence packaging](../measurements/supervisor-evidence.md), and the [measurement dictionary](../measurements/guide.md). This result supplements the older progress paper; it does not silently change that paper's frozen cohort.
