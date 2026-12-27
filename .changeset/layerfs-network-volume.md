---
"@sma1lboy/rove": patch
---

[cli] [daemon] On a Mac that has not let Rove read network volumes, starting a LayerFS session no longer hangs. After 3 seconds it unmounts the folder and says what to allow, and where.
