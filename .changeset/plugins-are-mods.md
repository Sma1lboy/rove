---
"@sma1lboy/rove": patch
---

[cli][tui][web][daemon] Plugins are now called mods everywhere, and the old names are gone. `rove plugin` is `rove mod`, the manifest is `rove-mod.toml`, commands get `ROVE_MOD_*` instead of `ROVE_PLUGIN_*`, the SDK is `@sma1lboy/rove-mod-sdk`, and the marketplace reads the `rove-mod` GitHub topic. A mod's long-lived UI process is declared under `[process]` instead of `[mod]`, the registry events are `mod.enabled` and `mod.disabled`, and chords in `keybindings.yaml` go under `mods:`. Installed mods move from `~/.rove/plugins` to `~/.rove/mods` on first start; each one loads again once its manifest is renamed.
