---
"@sma1lboy/rove": patch
---

[web][cli] Ask an agent for a new look in one sentence ("make Rove cyberpunk") and the Rove you are looking at changes: the agent writes the theme, installs it with `rove theme add --use`, and an open web page now follows a theme change by itself, with no reload, as the TUI already did. `rove theme use <name>` switches to a bundled or installed theme, `rove theme list` ends with the two themes in use, and adding a package whose component does not compile is refused with the file and line instead of installing a broken package.
