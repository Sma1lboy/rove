# Cloud sandboxes (E2B and Daytona)

Run a session's files and commands inside an [E2B](https://e2b.dev) or [Daytona](https://www.daytona.io) cloud sandbox while the agent runs locally. Multiple sessions can share one sandbox.

![Multiple local sessions share one cloud sandbox for files and commands, and billing for a running sandbox stops when it closes with its session or goes unused for an hour](assets/automation/machines-sandbox.svg)

**Cloud sandboxes cost money until they close, and each provider bills its own account.** E2B charges your E2B account for a running sandbox; Daytona charges your Daytona account. A sandbox opened with a session (`add --sandbox e2b`, `add --sandbox daytona`, or **New E2B sandbox** / **New Daytona sandbox** in the web composer) belongs to that session: deleting or archiving the session closes the sandbox, and other sessions working in it lose their workspace. Deleting or archiving those other sessions leaves it open. A sandbox opened on its own (`rove machine sandbox new e2b` or `rove machine sandbox new daytona`) has no owner and closes when its last session is deleted. Closing it by hand works at any time, and [an unused sandbox stops by itself](#when-nobody-uses-it). Rove closes it through its provider even if the sandbox stopped answering. If the provider refuses to close it, the Machines dialog marks the sandbox as possibly still running and still charging you until you close it there or in the provider's dashboard (E2B or Daytona).

Daytona's free tier limits the whole account to 10 vCPU, 10 GB RAM and 30 GB disk, and one sandbox can get at most 4 vCPU, 8 GB RAM and 10 GB disk. New Daytona sandboxes default to **medium** (2 cores, 4 GB RAM, 8 GB disk), which is enough for Rove's own checks; opening a second sandbox that does not fit fails right away with Daytona's quota message instead of hanging. Pick another size in **Connectors → Daytona**, with `rove machine sandbox new daytona --size small|medium|large`, or with `rove api add --sandbox daytona --sandbox-size small|medium|large`:

| Size | vCPU | RAM | Disk | Daytona snapshot |
|---|---|---|---|---|
| `small` | 1 | 1 GB | 3 GB | `daytona-small` |
| `medium` (default) | 2 | 4 GB | 8 GB | `daytona-medium` |
| `large` | 4 | 8 GB | 10 GB | `daytona-large` |

## Connect

Paste your API key in **Connectors → E2B** or **Connectors → Daytona**, set `E2B_API_KEY` / `DAYTONA_API_KEY` (or in `~/.env`), or run:

```bash
rove machine sandbox login e2b
rove machine sandbox login daytona
```

Keys are verified with the provider first and saved to `~/.rove/e2b.json` or `~/.rove/daytona.json` (mode `0600`). **Disconnect** in the matching connector forgets that provider's saved key. It refuses while one of its sandboxes is open, because Rove needs the key to reach and close it.

**GitHub token opt-in:** by default, sandboxes receive no GitHub token: only public repos clone and branches cannot be pushed. Allowing it passes your `gh auth token` as `GH_TOKEN` into new sandboxes (and configures git to use it), where anyone with sandbox access can read it. Toggle with `rove machine sandbox github allow` or `deny` or in either connector. When you dispatch a Daytona session without this opt-in, the dispatch result says `sandboxNotice` and the web composer shows a toast explaining that pushing will fail and how to allow it. Private clones that fail to clone also include the hint.

## Open, use, and close

```bash
rove machine sandbox new e2b                 # prints alias, e.g. e2b-i8f3k2ab
rove machine sandbox new daytona             # medium by default; add --size small|large
rove api add --workspace-on e2b-i8f3k2ab --clone --repo sma1lboy/rove --prompt "fix the flaky test"
rove api add --sandbox daytona --repo sma1lboy/rove --prompt "update the docs"   # opens a new sandbox
rove machine sandbox list
rove machine sandbox close daytona-1a2b3c4d
```

E2B sandboxes install Rove `next` through the E2B image and ambient tooling. Daytona sandboxes start from a Daytona snapshot with Node, npm, Bun and git, install `@sma1lboy/rove@next` from npm (Rove's installer at `rove.run` is not reachable from Daytona's default egress), and use `taskset` to pin commands to the sandbox's real vCPU count so tools that read `nproc` (which reports the host's 48 cores) do not oversubscribe memory. Three sessions and a shell tab use about 125 MB of a sandbox's RAM. A sandbox that stops answering shows as offline in the Machines dialog. Closing a sandbox deletes everything left inside it in the provider.

Daytona's default egress reaches `registry.npmjs.org`, `github.com`, `api.github.com`, `bun.sh`, `api.anthropic.com`, `api.openai.com`, `openrouter.ai` and `api.deepseek.com`; it does not reach `rove.run`, `example.com` or `www.google.com`, and some optional downloads (for example browser binaries) may fail. Errors name the failing step instead of hiding it.

Daytona mounts `/tmp` as noexec, so Rove creates `$HOME/.rove/tmp` and runs session commands, piped commands and PTY shells with `TMPDIR` pointing there. Piped stdin, stdout and stderr are passed through as raw bytes, and a piped command's exit code is preserved.

In the web composer, pick **New E2B sandbox** or **New Daytona sandbox** from the machine chip, or close a sandbox from the Machines dialog. Start session there returns at once: the session waits under **Starting** at the top of the session list, its page shows each step (opening the sandbox, installing Rove, cloning), and the composer is free for the next session. When it is ready the row becomes the session and the first message goes in. A start that fails stays there with the reason, **Retry** and **Remove**; **Remove** closes a sandbox it opened.

## When nobody uses it

**Daytona:** Rove stops a sandbox an hour after a session last worked in it. A session counts as working while its agent's turn runs, wherever the agent is, including during one long command. Being connected, waiting for your answer, or a command you started in a shell tab does not count.

A stopped sandbox keeps its files for 24 hours, then Daytona deletes it. Press **Start sandbox** on its session or in the Machines dialog, send its session a message (`rove api send`), or run `rove machine exec <alias> true`, to start it again; programs that were running in it are gone. Looking at a session, listing sessions and Rove's own reconnects never start it. While it is stopped Daytona charges only for the disk, which still counts toward your account's limit.

Daytona also stops a sandbox itself after an hour without a connection or a command from Rove, even in the middle of work. That can happen when this computer sleeps, goes offline or quits Rove, and when the agent runs inside the sandbox (`--engine-there`) with no Rove window open. The files are kept for the same 24 hours, but push anything you cannot lose.

A sandbox opened by a 0.9.355 preview is deleted as soon as it stops, and Daytona does not let that be changed. Rove leaves such a sandbox running until you close it.

**E2B** closes a sandbox, files included, an hour after Rove last connected to it or ran a command in it. The Hobby tier also caps a sandbox at 1 hour in total, and Pro at 24 hours.

## Provider differences

Both providers share the same connector behavior, CLI verbs, machine registration, lifecycle rules and Machines dialog. The parts that differ are kept behind one small provider interface (`packages/rove-core/src/machines/sandboxes/`): key verification, create, connect, run a command (including stdin/stdout for `rove machine exec` and the daemon relay), list whether it still exists, and close. E2B uses its SDK already in the tree; Daytona calls its v0 REST API at `https://app.daytona.io/api` and toolbox directly, with no extra dependency. A Daytona sandbox briefly remains in the provider's list as a `DESTROYED_` / `destroying` entry after deletion; Rove treats those as gone. Older versions of Rove can read a machine registered with `provider: "daytona"` without crashing, though they cannot reach or close it.

Not supported yet: sandbox snapshots/pause, other providers, `rove machine mcp`, and the TUI new-session machine picker.
