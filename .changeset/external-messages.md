---
"@sma1lboy/rove": patch
---

[web] [tui] [cli] Outside agents can send you messages through an end-to-end encrypted inbox on Rove's relay. `rove inbox token add --name grokbot` (or Settings → Connectors → Inbox) makes a token and prints the prompt to give the sending agent: it encrypts a small JSON envelope with `age` and posts it with curl. Each message is a row in a new External messages workspace at the bottom of the sidebar. The sender marks it `notify` or `agent`: a notify starts nothing and opens as the message itself, with a button (⏎ in the terminal) to give it to an agent; an agent message starts your default engine on the text, marked as untrusted, and only for a token made with `--agent`, so a token you hand out can never start anything by itself. `--to routine:<id>` starts a routine instead. Tokens have a rate, burst, daily cap and expiry, and can be revoked; `rove inbox rotate` replaces the address and key.
