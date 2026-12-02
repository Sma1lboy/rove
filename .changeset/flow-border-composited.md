---
"@sma1lboy/rove": patch
---

[web] The flowing border around a working session no longer repaints the whole pane on every frame. Chat view on a Mac dropped to a low frame rate while a turn ran, because every frame redrew all of the conversation's text.
