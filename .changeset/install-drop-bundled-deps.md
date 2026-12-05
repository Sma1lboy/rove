---
"@sma1lboy/rove": patch
---

[cli] Installing Rove downloads and unpacks less: e2b, react, yaml, smol-toml and the xterm packages were already bundled into the CLI, so they are no longer installed a second time (fresh macOS install 137 MB → 110 MB, download 61 MB → 38 MB).
