---
"@sma1lboy/rove": patch
---

[cli] [daemon] [web] An E2B sandbox is now a machine several sessions share: open one with `rove machine sandbox new e2b` or from the Machines dialog, pick it in the composer's machine chip, and it closes when the last session on it is deleted, after an hour unused, or by hand. Connect E2B once in Settings → Connectors → E2B or with `rove machine sandbox login e2b`: the key is checked with E2B and saved for you only. Your GitHub login goes into sandboxes only after you allow it.
