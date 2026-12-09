---
"@sma1lboy/rove": patch
---

[daemon] WeChat and Lark reach a bot that has no session tab yet (one made with `--no-hello`, or whose tabs were all closed): its session starts and the message arrives, instead of failing with TAB_NOT_FOUND. Switching WeChat to another bot, or off, applies to the very next message instead of after the current long poll (up to 35 seconds). A picture sent from WeChat shows in its bubble in the bot's chat instead of "Image failed"; WeChat pictures and files now land in `~/.rove/attachments/`. When Lark is connected to no bot, the reply saying so goes in the message's thread.
