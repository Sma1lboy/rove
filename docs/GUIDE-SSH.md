# Keep coding agents running over SSH

Run Rove on a remote machine and your coding agents keep working after you close the laptop or the SSH connection drops. Run `rove` again to reattach and see everything they did.

## Start on the server

Install Rove and your engine CLIs on the machine you SSH into, then:

```bash
ssh devbox
cd your-repo
rove
```

Start as many sessions as you need. Each one runs in its own git worktree on that machine.

## Leave and come back

Press `ctrl+q` twice, close the terminal, or lose the connection. The engines keep running in Rove's PTY host, which is separate from the TUI, so nothing stops.

```bash
ssh devbox
rove      # reattaches; the last ~512 KiB of each session's output replays
```

While you were away, completions, failures, usage limits and permission prompts were recorded in the Inbox. Press `ctrl+a` `i` to read them, or `F7` to jump to the next one.

You can attach from more than one terminal at once. Output mirrors to all of them; scroll position and unsent drafts stay local to each.

## Without tmux

You don't need tmux or screen for this. Rove's PTY host keeps engine processes alive on its own, and restarting a tab reopens the same conversation for engines that support resume (Claude Code, Codex, Kimi, Pi and others, see [Resume and fork conversations](ENGINES-RESUME.md)).

## From your phone or another machine

- [Web client](WEB.md): `rove --web` opens the same sessions in a browser; the [iOS](IOS.md) and [Android](ANDROID.md) apps connect to it from your phone.
- [Machines](MACHINES.md): connect several computers over SSH and see all their sessions in one sidebar.

## More

- [Detach, reattach and end](SESSIONS-DETACH.md): what keeps running, what ends a session, and scrollback settings.
