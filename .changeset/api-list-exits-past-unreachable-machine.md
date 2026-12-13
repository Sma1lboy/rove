---
"@sma1lboy/rove": patch
---

[cli] `rove api list` exits as soon as it prints, even when a registered machine never answers. It used to print the list, then sit there until the ssh it had started to that machine gave up, which could take minutes.
