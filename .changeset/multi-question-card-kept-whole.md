---
"@sma1lboy/rove": patch
---

[web][cli] When a bot asks you several questions at once and a message arrives before you finish (yours or another session's), every question you have not answered yet stays open in the Inbox, and your answer still reaches the bot. Before, only the question on screen was kept, and a bot started before the last update lost all of them; such a bot now holds the message until you answer instead.
