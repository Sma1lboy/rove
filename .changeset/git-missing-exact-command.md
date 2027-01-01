---
"@sma1lboy/rove": patch
---

[cli] On a computer without git, `rove doctor` and the first page of the terminal give the exact command for that system (apt, dnf, pacman, zypper, apk, winget), not "use your package manager". On Windows, Rove also finds Git Bash when Git is in a folder of your choice.
