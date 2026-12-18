---
"@sma1lboy/rove": patch
---

[daemon] A bot no longer loses a setting when two places change it at once. Pausing a bot from the CLI while the web switches its model, or the web turning a connector off while the bot's session starts, could each write the bot's record over the other's change; every bot record write now waits its turn.
