---
"@sma1lboy/rove": patch
---

[web] Text you type in a file or project doc without pausing is no longer lost when the page crashes. Before, the browser's copy was written only after a one-second pause, so a crash took everything since the last one. Now at most about the last second is missing, or two seconds in a text over a million characters.
