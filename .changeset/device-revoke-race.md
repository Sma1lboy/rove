---
"@sma1lboy/rove": patch
---

[web] Revoking a device token with `--revoke-device` while the web bridge is running now sticks: the bridge marking another device as seen at the same moment no longer writes the revoked token back.
