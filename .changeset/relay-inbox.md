---
"@sma1lboy/rove": patch
---

[web] [cli] Outside agents can post to your routines through an end-to-end encrypted inbox on Rove's relay. `rove inbox token add --name grokbot --to routine:<id>` (or Settings → Connectors → Inbox) makes a token and prints the prompt to give the sending agent: it encrypts a small JSON envelope with `age` and posts it with curl. Each message starts the routine with the text in its prompt, marked as untrusted. Tokens have a rate, burst, daily cap and expiry, and can be revoked; `rove inbox rotate` replaces the address and key. A routine webhook from anything other than GitHub now also gets its body into the prompt, marked the same way.
