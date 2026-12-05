---
"@sma1lboy/rove": patch
---

[web] Use native Uint8Array.fromBase64 (with a loop fallback) for terminal stream decoding, skip per-frame Kitty image row scans when no Kitty images or placeholders exist, and deduplicate redundant terminal scroll callbacks.
