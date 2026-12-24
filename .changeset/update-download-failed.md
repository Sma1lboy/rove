---
"@sma1lboy/rove": patch
---

[cli] When an update cannot be downloaded, `rove update`, the web page's Update button and the terminal's Update page now say that nothing was installed. Before, they said the update was done. Installing Rove on another machine, in a sandbox or from Rove Desktop now names a failed download too, and `rove mod update --all` no longer says every mod is up to date when it could not reach GitHub.
