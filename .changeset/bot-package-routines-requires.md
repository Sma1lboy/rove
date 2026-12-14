---
"@sma1lboy/rove": patch
---

[cli] A bot package can bring routines and say what it needs. Each of `routines` becomes a routine that sends its prompt into the bot's chat on a schedule, with an optional precheck; you can pause or delete it in Routines, and deleting the bot deletes it. `requires` lists connectors, mods and command-line tools; when one is missing, `rove bot install` stops before making anything and says what to set up. Packages without them install as before.
