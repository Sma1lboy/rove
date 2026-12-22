---
"@sma1lboy/rove": patch
---

[web][tui][ios][android][cli] Auto routing is gone: its Settings page, the prompt classifier and `rove api add --tier`. Pick the engine, model and effort yourself, with the New session page or `--command`, `--model` and `--effort`; a script that still passes `--tier` gets an error that says so. Sessions started by tier open as before, your saved `autoRouting.*` settings are left alone, and a classifier key you saved stays in `~/.rove/secrets.json` until you delete it. **Set status** is gone from the session menus in the terminal, web and phone apps, along with the **Auto status flow** switch. Scripts can still use `rove api update --status`.
