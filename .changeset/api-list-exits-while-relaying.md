---
"@sma1lboy/rove": patch
---

[cli] `rove api list` exits as soon as it prints when a Windows machine is registered. It used to stay running for minutes whenever another Rove process was using the connection it had opened to that machine.
