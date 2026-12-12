---
"@sma1lboy/rove": patch
---

[daemon] Set `"usage.claudeQuota": false` in `rove config` to keep using Claude Code without letting Rove's quota probe read subscription credentials or contact Anthropic. This also disables Claude quota display and quota-based auto-resume.
