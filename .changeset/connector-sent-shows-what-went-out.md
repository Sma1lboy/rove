---
"@sma1lboy/rove": patch
---

[web] "Sent to WeChat" shows the text and attachments that actually went out, as `rove weixin send` now reports them (`Sent to WeChat: {...}`), so `$(...)` in a reply shows its result and a `--file` or `--attach` reply is no longer hidden. A send that is still running or was put in the background is not marked sent. A Lark reply is marked sent once `lark-cli` succeeded, and only with text the command holds verbatim. A file someone sends from WeChat shows as an attachment instead of a path, and another person's label shows their whole WeChat id or Lark open_id.
