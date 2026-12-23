---
"@sma1lboy/rove": patch
---

[tui] Starting Rove with its own `ROVE_HOME_DIR`, such as a sandbox, no longer rewrites the activity hooks your main Rove installed in your engines' settings. It only adds hooks to engines that have none. Settings also no longer lists Hermes as missing hooks that are installed.
