---
"@sma1lboy/rove": patch
---

[cli] `rove api list`, `--machine auto` and looking up an unknown `--task-id` no longer wait for registered machines that are down. With a dead machine registered, `list` took 8 to 20 seconds every time; it now takes that wait once, then answers at once, names the machine in `unreachableMachines` and rechecks it in the background. Rove also stops redialling a lost machine every 20 seconds, and picks up a machine that was offline when Rove first looked for it.
