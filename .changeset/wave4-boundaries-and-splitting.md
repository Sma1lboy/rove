---
"@sma1lboy/rove": patch
---

[web][cli][daemon] Improved web client code-splitting (eliminated all Vite `[INEFFECTIVE_DYNAMIC_IMPORT]` warnings, broke the 44-file dynamic cycle in `rove-web`, and shrank the `shared` chunk by 271 kB) and tightened internal architecture boundaries: layered `rove-core/src/lib/` (`pure/` vs `node/`), `rove-core/src/engine/`, and `rove-web/src/terminal/`, moved the chat-connector registry into `rove-core` to eliminate the last reverse client-to-`rove` deep import, and added the `web-off-node` browser-safety architecture guard.
