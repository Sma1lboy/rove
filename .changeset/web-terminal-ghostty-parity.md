---
"@sma1lboy/rove": patch
---

[web] The terminal now draws in the font you picked (JetBrains Mono by default) instead of falling back to the system monospace, and fuses `=>`, `!=`, `->` into one glyph like Ghostty (Settings → Appearance → Font ligatures turns it off). Emoji with VS16, ZWJ families, flags and skin tones take two columns, as in Ghostty. The terminal answers window and cell pixel size queries (`CSI 14t`/`16t`/`18t`), reports in-band size changes (mode 2048) and light/dark switches (mode 2031) to programs that ask, and DA1 now reports what it supports (`?62;22;52c`).
