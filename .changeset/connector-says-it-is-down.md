---
"@sma1lboy/rove": patch
---

[web][tui][cli] When Lark or WeChat stops receiving messages, Rove now says so, with the reason and what to run: in the web app's connector card, list, bot panel and sidebar, in the terminal under Settings → Chat apps, and in `rove lark status` and `rove weixin status`. Before, all of them said "connected" as long as the app had been set up. A drop of a few seconds is not shown, and the status changes back by itself. Lark also starts again after you install a missing `lark-cli`; before, it waited for a daemon restart.
