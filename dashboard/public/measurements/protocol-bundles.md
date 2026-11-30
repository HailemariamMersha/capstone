# Protocol ZIP bundles

Researchers can choose **Protocol bundle (ZIP)** or **Protocol bundle with raw evidence (ZIP)** in trip details. The backend endpoint is `GET /api/v2/research/trips/{id}/export?format=zip&includeRaw=false` with the usual researcher bearer token. Existing complete JSON, combined CSV and windows CSV are retained. Payment mappings and credentials are not included.

The ZIP has one `trip-<id>/` directory. Each JSONL line is an envelope with `type`, `id`, `version`, `sessionId` and `payload`. A measurement payload preserves its original fields and nested probes, baselines and traceroute hops; it is not an aggregated CSV row. Measurements additionally carry `target` (host, port, role and classification source) and `rawReferences`. Outcomes include successes, timeouts, skipped opportunities and interruptions. UTC fields and decimal nanosecond strings keep their original meaning.

| File | Meaning |
| --- | --- |
| `manifest.json` | Trip and frozen configuration/hash, receipt, ordered segments/session records, counts, known M-Lab usage/completeness, ledger snapshots and payload file SHA-256 values |
| `icmp_primary.jsonl`, `icmp_control.jsonl` | ICMP parent measurements separated by recorded/configuration-supported role |
| `tcp_primary.jsonl`, `tcp_control.jsonl` | TCP connection attempts separated by role; destination port is included when available |
| `udp.jsonl` | UDP burst measurements with every retained individual observation |
| `traceroute.jsonl` | Complete trace parents with nested hop/probe observations |
| `cdn.jsonl`, `resolver.jsonl` | Object fetches and resolver discovery, including missing/failed results |
| `mlab.jsonl` | Download/upload directions, partial evidence and pre-dispatch skips |
| `windows.json` | All recorded round plans, normalized windows and captured quota decisions |
| `events.jsonl`, `snapshots.jsonl` | One original event/context record per line |
| `raw/<group>.jsonl` | Optional raw objects, one per source path; join through `rawId` |

All standard protocol files exist even when empty. Unclassifiable historical ICMP/TCP goes into `icmp_unclassified.jsonl` / `tcp_unclassified.jsonl`; unfamiliar measurement types go into `additional_measurements.jsonl`. Other unfamiliar record kinds use `additional_records.jsonl`. Session records remain in manifest segment entries so every received record has a home.

Large `raw` objects on parents and nested observations are moved to optional sidecars. Every reference includes a stable `rawId`, sidecar filename, JSON pointer relative to `payload`, recorded library/version/source and an `included` flag. When raw is omitted, these references explicitly describe deferred data. Selecting the raw option includes it. Other fields, including unfamiliar ones, remain in the payload. Complete original JSON remains authoritative and unchanged.

Hashes cover exact uncompressed UTF-8 file bytes. `manifest.json` is excluded from its own list to avoid a self-referential hash. Its format block documents row meanings; the [column dictionary](columns.md) explains existing measurement values and missing data. Verify with Python `hashlib.sha256(z.read(path)).hexdigest()` against each manifest entry. Empty files have zero rows and the standard empty-file digest.

An export uses one repeatable read-only database snapshot. Partial uploads stay partial and include only received records, with expected versions retained in the manifest. Private temporary files and an 8 MiB spooling threshold bound memory; request completion/cancellation cleans up. The archive is generated on demand rather than stored as another copy of the study dataset.
