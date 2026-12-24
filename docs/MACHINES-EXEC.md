# Run one command on a machine

`rove machine exec` runs a shell command on another computer and gives you its output and exit code. It works the same over SSH and the relay.

![A command typed on this computer runs on gpu: a local file goes in as stdin, the output comes back as stdout, and the exit code is the command's own](assets/automation/machines-exec.svg)

```bash
rove machine exec gpu 'git -C /home/me/app status --short'
```

`gpu` is a name from `rove machine list`. The command runs in the home folder of your user there.

## Flags

Put flags before the machine's name. Everything after the name belongs to the command.

| Flag | What it does |
|---|---|
| `--cwd <dir>` | Run in this folder. It must exist |
| `--timeout <seconds>` | Stop the command after this long, up to 86400 |
| `-t` | Give it a terminal, for programs like `htop` |

`-t` and `--timeout` do not work together.

## Copy a file

```bash
rove machine exec --cwd /home/me/app gpu 'cat > notes.txt' < notes.txt
rove machine exec --cwd /home/me/app gpu 'cat build/report.pdf' > report.pdf
```

The first sends a file, the second fetches one. Binary files arrive unchanged.

## Exit codes

| Code | Meaning |
|---|---|
| 124 | `--timeout` ran out |
| 255 | Rove could not run the command, or lost the connection |
| Any other | The command's own exit code |

On 255, read the message. **"The relay link dropped before the command finished" means the command had started.** Check what it did before you run it again. The other messages mean it never ran.

`--timeout` and `ctrl+c` also stop the command on the other computer, with everything it started. It gets two seconds to clean up. If Rove cannot reach that computer to stop it, or it runs Windows over SSH, the message says **the command may still be running there**.

## See also

- [Machines](MACHINES.md): add a computer
- [Pair through the relay](MACHINES-RELAY.md)
- [Agent here, work there](MACHINES-WORKSPACE.md): a whole session instead of one command
