---
"@sma1lboy/rove": patch
---

[web] Text files up to 50 MB can be edited, before it was 4 MB. A file that is not UTF-8 (GBK, Big5, Shift JIS, EUC-KR, Windows-1252, UTF-16) opens once you pick its encoding and is saved in it, with everything you did not touch the same byte for byte.
