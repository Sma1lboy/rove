---
"@sma1lboy/rove": patch
---

[cli] A `rove api` command sent to another machine reads the files you name on your own computer. `routine-respond --prompt-file`, `memory-add --text-file`, `web --steps-file`, `report --json` and prompt files inside `batch` used to send the path, so the other machine looked for the file there. `--prompt-file -` and `batch` from stdin now work with `--machine` instead of arriving empty.
