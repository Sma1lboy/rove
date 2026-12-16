---
"@sma1lboy/rove": patch
---

[web][daemon][cli] Cut end-to-end Web, Desktop, bridge, and daemon hot-path latency across startup, session switching, and list views: instant `localStorage` SWR boot snapshots, 29.7% smaller Brotli eager wire bytes with lazy locale chunks and `font-display: swap`, RAM pre-compressed Brotli/Gzip + ETag/304 static serving, expanded 12-slot web terminal pool and Desktop Ghostty LRU surface pool with deterministic loopback port reuse, universal hover/idle transcript prefetch with debounced sharded persistence and SWR/singleflight caches across bridge ops and usage ledger, fast RAM-backed `output.read`/`term.attach` skipping redundant liveness/list IPCs, bounded JSONL window LRU + O(1) edge hashing, coalesced async PTY freezes, and O(N) `RowStatusStore` indexing.
