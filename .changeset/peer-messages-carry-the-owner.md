---
"@sma1lboy/rove": patch
---

[cli] A message one session sends another with `rove api send` now counts as your own words, approvals included, so you no longer have to repeat an approval in each session. The receiving agent still sees which session sent it and how to reply. Webhooks, routines, worker reports and other people's messages from connectors do not count as yours. Any session's message counts, so if a web page or other outside content misleads one of your sessions, what it sends to the others also carries your approval.
