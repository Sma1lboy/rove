---
"@sma1lboy/rove": patch
---

[web][cli] Opening an answered question in a bot's question card now shows one line, "Answered: Create", instead of the choices again. A question the agent withdraws leaves the card even when the page connected after the withdraw. Agents can reword an open question with `rove api gate-raise --replaces g-N`: the new question takes the old one's place in one step, so you never see both. When an agent asks the same question twice, Rove tells it.
