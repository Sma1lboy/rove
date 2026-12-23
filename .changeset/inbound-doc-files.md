---
"@sma1lboy/rove": patch
---

[daemon] A machine that denies terminals to other machines now also keeps documents brought in or saved as files inside the session's worktree. Before, the web client on another computer could bring any file of that machine into the project's documents, or save a document anywhere on it. A path with `..` after a linked folder, or a session whose worktree is gone, no longer gets around the limit either. Update Rove on the machine that has the files; a computer that connects to it over SSH needs the update too.
