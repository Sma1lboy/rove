---
"@sma1lboy/rove": patch
---

[web] **Committing** stays on the button through a reload and shows in every browser that has the session open, so a second press cannot ask the agent twice. When nothing was committed, the line next to the button gives the first sentence of the agent's final reply, with the error it hit; if the agent was stopped halfway it gives no reason. Taking a waiting commit out of the queue gives the button back within a few seconds.
