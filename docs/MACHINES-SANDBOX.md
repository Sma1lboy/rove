# Cloud sandboxes (E2B and Daytona)

Run a session's files and commands inside an [E2B](https://e2b.dev) or [Daytona](https://www.daytona.io) cloud sandbox while the agent runs locally. Multiple sessions can share one sandbox.

![Multiple local sessions share one cloud sandbox for files and commands, and billing stops when the sandbox closes with its session or after 1 hour idle](assets/automation/machines-sandbox.svg)

**Cloud sandboxes cost money until they close, and each provider bills its own account.** E2B charges your E2B account for a running sandbox; Daytona charges your Daytona account. A sandbox opened with a session (`add --sandbox e2b`, `add --sandbox daytona`, or **New E2B sandbox** / **New Daytona sandbox** in the web composer) belongs to that session: deleting or archiving the session closes the sandbox, and other sessions working in it lose their workspace. Deleting or archiving those other sessions leaves it open. A sandbox opened on its own (`rove machine sandbox new e2b` or `rove machine sandbox new daytona`) has no owner and closes when its last session is deleted. Any sandbox also closes after 1 hour idle (Daytona auto-stops and auto-deletes after 60 idle minutes; E2B's Hobby tier caps at 1 hour and Pro allows 24 hours) or when closed manually. Rove closes it through its provider even if the sandbox stopped answering. If the provider refuses to close it, the Machines dialog marks the sandbox as possibly still running and still charging you until you close it there or in the provider's dashboard (E2B or Daytona).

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

## Provider differences

Both providers share the same connector behavior, CLI verbs, machine registration, lifecycle rules and Machines dialog. The parts that differ are kept behind one small provider interface (`packages/rove-core/src/machines/sandboxes/`): key verification, create, connect, run a command (including stdin/stdout for `rove machine exec` and the daemon relay), list whether it still exists, and close. E2B uses its SDK already in the tree; Daytona calls its v0 REST API at `https://app.daytona.io/api` and toolbox directly, with no extra dependency. A Daytona sandbox briefly remains in the provider's list as a `DESTROYED_` / `destroying` entry after deletion; Rove treats those as gone. Older versions of Rove can read a machine registered with `provider: "daytona"` without crashing, though they cannot reach or close it.

Not supported yet: sandbox snapshots/pause, other providers, `rove machine mcp`, and the TUI new-session machine picker.
