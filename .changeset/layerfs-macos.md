---
"@sma1lboy/rove": patch
---

[daemon] `--workspace layerfs` also runs on macOS 26 and later. A LayerFS session now comes back at its last checkpoint after a reboot or after LayerFS stops, with a notice naming that checkpoint; before, it opened on an empty folder and could only be deleted with `--force`. A repo's first LayerFS session takes along the `node_modules` and `.venv` of your checkout, so later sessions start with dependencies in place. Undoing a rewind works; it failed with `NotFound`.
