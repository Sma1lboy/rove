---
"@sma1lboy/rove": patch
---

[cli] On an Apple silicon Mac and 64-bit Intel Linux, installing Rove no longer downloads OpenTUI's stock native library next to Rove's own build, which is the one these platforms run. That saves about 6.6 MB. `ROVE_STOCK_OPENTUI=1` still switches to the stock library once you install it yourself; see Troubleshooting install.
