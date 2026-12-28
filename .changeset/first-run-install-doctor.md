---
"@sma1lboy/rove": patch
---

[cli] A fresh install works from the README's lines. The `curl` installer puts Rove on your `PATH` for zsh, bash and fish even when the shell has no config file yet, says which file it wrote, and ends with the one line to run in the terminal you are in. `rove doctor` before the first launch now says that Rove has not been started yet and what to do next, instead of reporting faults, and no longer lists processes left behind by another Rove home.
