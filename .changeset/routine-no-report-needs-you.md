---
"@sma1lboy/rove": patch
---

[web] A routine whose last run never reported back now sits under Needs you with a red mark and says what happened in plain words instead of `stalled: tab state: idle`, with Open session next to it. On a phone it used to show nothing at all. A run that ended its turn quietly, or replied with `routine-respond`, clears an older failure from the list. A routine you paused yourself stays under Paused and out of the count whatever its last run did; one Rove paused after 4 failures in a row still needs you.
