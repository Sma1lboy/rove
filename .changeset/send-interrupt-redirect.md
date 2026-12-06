---
"@sma1lboy/rove": patch
---

[cli] `rove api send --interrupt` redirects a working session in one call: it stops the running turn with the engine's own interrupt key and the new prompt goes in as soon as the turn stops. An idle session takes the prompt at once, and one waiting on a permission menu is left alone and gets it when that turn ends.
