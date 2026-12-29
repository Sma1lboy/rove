---
"@sma1lboy/rove": patch
---

[web] **Commit** tells the agent to commit right away. Before, it put a long prompt in the message box and you still had to press Enter. The button says **Committing**, then **Committed**; if nothing was committed, the agent's reason stands next to it. Press it while the agent is busy and it waits for the turn to end. In the chat it reads "Commit these changes". The Diff panel opens on your code: the scope is the panel's title, search and the rarer tools sit behind two icons, and Git's raw header lines are gone. Lines that did not change show as "12 unchanged lines"; click to see them. A file that another session is changing too says so in its own title. `ws` is now "Ignore lines where only spacing changed". Comments and notes are both called notes, and Enter saves one. A branch with only commits says "2 commits" instead of "No changes".
