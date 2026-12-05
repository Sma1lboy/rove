---
"@sma1lboy/rove": patch
---

[web][tui][cli] Redesign the Connectors page for phone viewports using borderless grouped cards, full-width segmented tabs, aligned inline rows, and bottom-sheet confirmations, leaving the desktop layout unchanged. Fix last-active engine persistence so contributed engines (such as Antigravity, Gemini CLI, and OpenCode) are remembered as `lastActiveVendor`, local engines launched against remote/auto workspaces are recorded, and the mobile New session composer persists `preferred`, keeps manual picks intact during refetches, and refreshes when reopened or foregrounded.
