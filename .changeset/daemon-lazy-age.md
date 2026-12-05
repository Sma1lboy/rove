---
"@sma1lboy/rove": patch
---

[daemon] The daemon starts a little faster: it loads the encryption code for the relay inbox only when a message actually needs to be encrypted or decrypted, instead of on every start.
