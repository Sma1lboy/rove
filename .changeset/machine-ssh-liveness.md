---
"@sma1lboy/rove": patch
---

[cli][daemon] `rove api list` no longer hangs when a registered machine drops off the network. Rove's ssh connections to other machines now give up on a host that does not answer and notice a connection that died, so one offline machine can no longer leave every later command waiting forever, and the list stops waiting on a machine as soon as its 8 seconds are up.
