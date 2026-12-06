---
"@sma1lboy/rove": patch
---

[web] Make the Ghostty Worker terminal (`libghostty-vt` WASM + `OffscreenCanvas`) the default renderer in rove-web, keeping `xterm.js` as a selectable fallback in Settings → General with a one-time migration notice and quick rollback button for existing users.
