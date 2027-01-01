---
"@sma1lboy/rove": patch
---

[web][tui][ios][android][daemon] A session started without a folder now gets an empty folder of its own, `~/.rove/sessions/<date>-<random>`, instead of your home folder. Claude no longer stops there to ask whether you trust the folder, nor in the folder of a routine without a workspace. The agent does not see the files in your home folder unless you name a path; to work there, pick your home folder. New shell still opens there. Removing the session keeps the folder when anything is in it. Sessions that already run in your home folder go on there.
