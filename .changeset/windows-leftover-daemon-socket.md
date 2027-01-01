---
"@sma1lboy/rove": patch
---

[daemon][cli] On Windows, Rove starts again after a crash or a reboot left `daemon.sock` behind. Before, every start failed with "Failed to listen" until you deleted that file by hand. If the file cannot be removed, the error now says why, and `rove doctor` names it.
