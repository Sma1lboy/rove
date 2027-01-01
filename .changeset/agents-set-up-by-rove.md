---
"@sma1lboy/rove": patch
---

[web][ios][tui][daemon] Rove sets itself up in every coding agent it finds: the first session already knows how to use Rove, and the sidebar shows what it is doing. The **Connect** step on the first page, the skill question in the terminal app and the two install sections in Settings → Engines are gone. To keep Rove out of an engine, open it there and choose **Take Rove out**; Rove remembers. If setting up fails, that engine says which file to fix. Your own settings files keep their order, and a linked settings file stays a link.
