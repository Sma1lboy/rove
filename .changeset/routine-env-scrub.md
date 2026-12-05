---
"@sma1lboy/rove": patch
---

[daemon] Routines now always strip their own `webhook.secret` and internal Rove authentication tokens from subprocess environments, and support opt-in host credential scrubbing via `--scrub-env` and `--env-allow VAR1,VAR2` across prechecks, `--script` commands, and routine session launches.
