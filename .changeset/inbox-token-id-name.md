---
"@sma1lboy/rove": patch
---

[cli] [daemon] [web] Inbox tokens now have a separate name and id. The name is what rows and the untrusted marker show and can be in any language; the id is the lowercase handle `rove inbox token revoke` takes, made from the name when `--id` is left out. Tokens made before keep their name as their id.
