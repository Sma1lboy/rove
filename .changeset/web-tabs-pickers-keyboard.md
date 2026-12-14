---
"@sma1lboy/rove": patch
---

[web] Tabs and pickers now work fully from the keyboard. In a row of tabs, such as the ones in Connectors, `←` and `→` switch tabs, and the row takes a single `tab` press. In the engine, model, folder and branch pickers, typing a letter jumps to the first choice that starts with it, and `↑` and `↓` wrap around at either end. The digit keys, `enter` and `esc` work as before.

A row of choices like the Settings segmented controls is a single `tab` stop that `←` and `→` move through. A number field steps ten at a time with `pgup` and `pgdn`, jumps to its ends with `home` and `end`, and keeps stepping while you hold a step button. `esc` in a filled search field (Sessions, Bots, Settings) empties it and leaves the cursor there.
