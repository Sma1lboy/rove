---
"@sma1lboy/rove": patch
---

[web] [cli] A Claude chat that skips permissions no longer stops on an "Allow Bash?" card just because Claude Code could not read a command with certainty. An `rm` with an uncertain target goes back to Claude to rewrite. Removing your home folder, the working folder or a whole drive still asks, and the card now says why.
