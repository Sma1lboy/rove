---
"@sma1lboy/rove": patch
---

[web][cli] E2B sandboxes stay responsive with several sessions: each connection into a sandbox now costs about 3 MB instead of about 95 MB, so three sessions and a shell tab use about 125 MB of its 470. Deleting the last session closes the sandbox through E2B even when the sandbox has stopped answering; if E2B refuses, Machines marks it as still running. Keys typed into a sandbox shell arrive in order. Machines counts a sandbox's sessions and shows one that stopped answering as offline; removing a sandbox session says what happens to its worktree and the sandbox; the composer drops a closed sandbox; Connectors → E2B gains Disconnect, and the E2B card no longer stays blank after a reload.
