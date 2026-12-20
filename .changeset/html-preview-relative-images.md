---
"@sma1lboy/rove": patch
---

[web] An HTML file opened from Files now shows the images it references by a relative path (`<img src="shots/01.png">`), on desktop, through the bridge and on the phone. Each image is read through the same checks as any previewed file; remote images, paths that leave the worktree and missing files still don't load and keep their alt text.
