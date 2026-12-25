# Run work on a machine

Start a session on another computer from this one, or let Rove pick the least busy one. Any `rove api` command takes `--machine`.

![rove api add --machine auto compares the load per core of each machine that has the repo, and starts the session on the least busy one](assets/automation/machines-auto.svg)

```bash
rove api add --machine narwhal --repo sma1lboy/rove --prompt "fix the flaky test"
```

The agent runs here and works on files there ([how that works](MACHINES-WORKSPACE.md)). To run the agent there too:

```bash
rove api add --machine narwhal --engine-there --repo sma1lboy/rove --prompt "fix the flaky test"
```

In the web client, pick the machine from its chip under a new session's message box. **Agent runs on** is in the `⋯` menu.

**Anyone who can use this computer's Rove can run work on every machine registered here.** Guard its web token like an SSH key, and [limit what each machine accepts](MACHINES-INBOUND.md).

## Pick a machine

| `--machine` | Where it runs |
|---|---|
| `narwhal` | That machine |
| `auto` | The lowest load per core among machines with the repo |

`auto` stays on this computer unless another is lower by more than `0.25`. A machine that does not answer within 8 seconds is left out.

With a session's `--task-id` you need no `--machine`: Rove finds where it runs. For a plain shell command, use [`rove machine exec`](MACHINES-EXEC.md).

## Name the repo

Use `owner/name`, so the same command works on every machine. A path works too.

| Flag or command | What it does |
|---|---|
| `--clone` | Clone a missing repo into `~/.rove/repos` |
| `--allow-fork` | Accept a fork of the repo |
| `rove machine primary ~/code/rove` | Choose the checkout, when a machine has several |

`rove api repo-list --machine narwhal` lists what is there.

With a path on this computer, a base branch that has unpushed commits is refused (`UNPUSHED_BASE`). Push it first.

## Work with it

Open it like any session: terminals, **Files** and **Diff** show the other machine. Questions and finished turns reach your Inbox.

`land` pushes the branch and opens a pull request. A session in an existing folder there has no branch of its own, so `land` refuses.

Commit, Create PR and Merge PR run there, with that machine's own `gh` login.

## GitHub sign-in

Each machine uses its own `gh` login, and Rove stores no token. **Connectors → GitHub** manages this computer's account (**Connect GitHub** to sign in here and on online machines that are signed out; **Disconnect** to sign out `gh` for every tool). **Connectors → Machines** shows each remote machine's account:

| Button | What it does |
|---|---|
| **Use Rove's account** | Copy this computer's `gh` token to that machine |
| **Log in there** | Sign in directly on that machine |

## When the link drops

| Error | Meaning |
|---|---|
| `MACHINE_NO_ANSWER` | It may or may not have happened. Rove does not retry |
| `MACHINE_UNREACHABLE` | The computer is away; the session is still there |
| `MACHINE_VERSION_SKEW` | Rove there is too old. Update it |

## See also

- [Limit what other machines may do](MACHINES-INBOUND.md)
- [Agent here, work there](MACHINES-WORKSPACE.md)
