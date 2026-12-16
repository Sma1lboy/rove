---
"@sma1lboy/rove": patch
---

[web][cli][daemon] An External messages channel is now just a name you pick, in any language and with spaces. New channels get a random id instead of one made from the name, and two channels can no longer share a name. Rename any channel or give it its own icon from a short list with the pencil next to its name (web, desktop and phone) or `rove inbox token edit <id|name> --name … --icon …`. The icon shows on the channel card and on its messages in a bot chat; each message keeps the icon it arrived with. Only the name or icon changes: the token keeps working, and later messages land in the same row. Errors such as "this channel changed since you looked" now show in the web as written instead of a raw daemon message.
