---
"@sma1lboy/rove": patch
---

[daemon] `--workspace layerfs` runs on LayerFS 2: the session's folder is a FUSE mount owned by you, so the agent and its terminals run on the host with no Docker container and no sudo. The `experimental.layerfs` env file now sets `LAYERFS_BIN` to a LayerFS 2 `layerfs` command; a LayerFS 1.x env file is refused with a message naming it.
