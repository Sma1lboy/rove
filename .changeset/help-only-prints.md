---
"@sma1lboy/rove": patch
---

[cli] Adding `--help` or `-h` to any `rove` command or verb now only prints its usage. `rove pty-host --help` used to start a terminal host, and `rove web --help` ended in an error. Commands that pass arguments on still do: `rove machine exec deck 'ls --help'` runs `ls --help` on `deck`. In sessions created from now on whose files are on another machine, `rx --help` prints how to use `rx`.
