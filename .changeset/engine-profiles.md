---
"@sma1lboy/rove": patch
---

[cli] Add first-class named engine profiles under `engineProfiles` in `state.json` and `rove api add --profile <name>`: isolates per-profile config directories under `~/.rove/profiles/<vendor>/<name>/`, symlinks declared shared subdirectories (`skills/`, `plugins/`), atomically merges declared JSON settings without touching credentials, exports profile env vars across restarts and revives, and exposes configured profiles in `rove api engine-list`.
