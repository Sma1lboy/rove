---
"@sma1lboy/rove": patch
---

[web] [cli] A new bot runs Claude Code headless, through the Claude Agent SDK and your installed `claude`. Chat gets the reply, tool calls and permission questions as data instead of reading the terminal screen: text streams in as it is written, a question shows as a card, the mode chip and Stop talk to the session directly. The engine is listed as **Claude (headless)**; `rove bot create NAME --engine claude` keeps the terminal one.

[cli] `rove api interrupt` works on a custom engine that speaks a built-in engine's protocol. Before, it failed with "has not declared how it is interrupted".
