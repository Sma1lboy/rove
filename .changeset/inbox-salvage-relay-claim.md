---
"@sma1lboy/rove": patch
---

[daemon] An inbox file that cannot be read is copied aside before a new one is written, so its key and tokens are not lost. A crashed bridge's relay claim is released when another process has taken its pid, instead of blocking the relay until reboot.
