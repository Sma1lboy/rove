---
"@sma1lboy/rove": patch
---

[web][tui] Each mod that draws a panel now has its own row in the left rail under its own name, and its page no longer resets while the mod redraws. In the web app the **Mods** row is the manager: switch a mod on or off, remove it, or install one from `owner/repo`, each behind a confirmation. Removing a linked mod only makes Rove forget it; its folder stays. Settings and the manager now say **Mods** (模组) instead of Plugins; the `rove plugin` command and `rove-plugin.toml` keep their names.
