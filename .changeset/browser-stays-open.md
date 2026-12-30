---
"@sma1lboy/rove": patch
---

[web] A page in the Browser panel keeps working after Rove connects directly to the computer. Before, everything it loaded more than a minute later failed, so videos stayed at 0:00. On your own domain behind Cloudflare, videos and sounds can now be seeked, and play in Safari. Cloudflare also no longer keeps copies of preview files: it could hand a kept image, script or video to someone who was not signed in but had its address. To remove copies made earlier, purge the cache in Cloudflare.
