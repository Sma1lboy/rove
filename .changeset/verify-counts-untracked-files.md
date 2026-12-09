---
"@sma1lboy/rove": patch
---

[cli] `rove api verify` now sees files a session created but never staged: they count toward the risk profile and reach the verifier, so a session whose only change is new files is no longer skipped as an empty diff, and the session's own git index is left untouched.
