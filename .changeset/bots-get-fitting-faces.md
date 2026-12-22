---
"@sma1lboy/rove": patch
---

[web][cli] Every new bot gets its own face. A bot that makes a bot for you picks a look that fits its name and job; the approval card shows it and **Change look** changes it before you approve. The New bot dialog starts with a face your other bots do not wear, and `rove api bot-create` without `--look` gets one too. `rove api bot-look` lists the parts and changes a bot's face, and a part that does not exist is refused with the list of the ones that do.
