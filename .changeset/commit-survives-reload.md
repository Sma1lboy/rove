---
"@sma1lboy/rove": patch
---

[web] Reload the page while the agent commits, or open the session in another browser, and the button still says **Committing**. Before, it went back to **Commit**, and pressing it asked the agent again. When nothing was committed, the line next to the button gives the first sentence of the agent's final reply, with the error it hit. If the agent was stopped halfway, it gives no reason instead of an unrelated sentence. Taking a waiting commit out of the queue gives the button back within a few seconds.
