# Run work on a machine

Dispatch any `rove api` verb to a registered machine with `--machine`, pick the least-loaded host with `--machine auto`, or restrict forwarded actions with an inbound policy.

![A verb with --machine routes over the forwarded SSH socket to the remote inbound policy, which either runs the verb or returns INBOUND_DENIED](assets/automation/machines-run.svg)

## Run commands on a machine

**A daemon running `rove daemon start --resident` can dispatch to every machine registered on it. Guard its web/bridge token like an SSH key.**

Every `rove api` verb accepts `--machine <alias>`, and passing a remote `--task-id` routes automatically ([API](API.md#run-a-verb-on-another-machine)):

```bash
rove api add --machine narwhal --repo /home/nahuel/rove --prompt "fix the flaky test"
rove api add --machine narwhal --engine-there --repo /home/nahuel/rove --prompt "fix the flaky test"
```

By default, `add --machine` runs the engine **locally** against the remote worktree ([below](MACHINES-WORKSPACE.md)). Add `--engine-there` to run the engine on the remote machine instead. A machine paired through the relay works the same way without SSH ([Pair through the relay](MACHINES-RELAY.md)).

`rove machine exec <alias> '<command>'` runs one shell command on a machine and passes stdin, stdout, stderr and the exit code through ([Run one command](MACHINES-EXEC.md)).

### Inbound policy

Machines accept all forwarded verbs by default. Restrict what remote hubs may run on this machine:

```bash
rove machine inbound                   # show current policy
rove machine inbound deny land         # refuse land and publish
rove machine inbound allow land
```

Classes match `rove api schema --group` (`read`, `create`, `drive`, `edit`, `lifecycle`, …) plus `land`, `credentials` and `terminals`. Refused calls return `INBOUND_DENIED`. Stored locally in `state.json` (`machineInbound`).

For an SSH hub the policy covers forwarded `rove api` verbs and, with `terminals` denied, the files named in its other requests (it has a shell there anyway). For a computer paired through the relay it covers every request, sidebar and terminals included, and a refused one returns `MACHINE_INBOUND_DENIED`.

Denying `terminals` closes terminals to computers paired through the relay. It also keeps every other machine, SSH or relay, from reading files outside a task's worktree with `worktree-file`, `worktree-file-part` or `worktree-diff-file`, or listing and searching folders outside it with `--dir`, or reading and saving text there with `worktree-text` and `worktree-write` (`INBOUND_DENIED`), or from sending one by path (`--prompt-file`, `page-publish --file` and the like): the file must be in the worktree of the call's `--task-id`. Git folders inside the worktree are closed to them as well ([details](MCP.md#permission-modes-and-security)). The same holds when the web client on an SSH hub brings a file into the project's documents there or saves a document as a file. A computer paired through the relay is refused both, in the worktree too. A prompt file named in `rove api send --machine` is read on the computer you run it on and is not limited. Your own reads on this machine are not limited. `rove api integrate --check` from another machine is refused too, because it runs a command, and so is `discover-adoptable`, because git runs programs named in the config of the folder it scans.

With `terminals` denied, another machine can adopt and remove worktrees of this machine's projects only: the folders in your sidebar, named by their own path. `repo-match --path` answers for those and for task worktrees, and refuses any other path. Your own adopting and removing here is not limited. Starting a session in another folder is what `create` allows, so deny that too to stop it.

The limit works on the machine that has the files, so that machine needs a Rove that knows it: after an update there, restart its daemon (`rove daemon restart`). The computer connecting over SSH needs the update too, because it is the one that says a request came from another machine. For a computer paired through the relay, the machine with the files marks its requests itself. A computer with SSH access has a shell and can read files without Rove; deny `terminals` is not a wall against it, and neither is `deny edit`: documents can still be changed over SSH.

Denying `terminals` alone does not stop another machine from running commands here. It can still start a session with a command of its choice, tell an agent to run one, or add a routine with a script. To stop that, also deny `create`, `drive`, `edit`, `workitems`, `routine` and `land` (`land --verify` starts an agent).

### GitHub credentials

Rove stores no GitHub token; each machine uses its own `gh` login. Open **Connectors → Machines** in the web client (or run `rove api github-status --machine <alias>`) to see each machine's account:

- **Connect** signs the hub in via GitHub device flow and automatically signs in signed-out online machines (never overwrites a machine signed into a different account).
- **Use Rove's account** (`rove api github-sync --to <alias>`) copies the hub's `gh` token over the forwarded socket without logging or storing it.
- **Disconnect** signs out the hub's `gh` CLI for all tools.

Block remote credential changes on a machine with `rove machine inbound deny credentials`.

## Working on a remote task

Open a remote session in the TUI or web client just like a local one: terminals attach live, dead tabs reopen remotely, and **Files** / diffs read the remote worktree. Opening a file in an external editor stays on the host that holds the files.

- **`--machine auto`:** picks the machine with the lowest load per core among hosts that have the repo (prefers the local machine unless another is lower by more than `0.25`). A machine that does not report its load within 8s, or that [recently failed to answer](API.md#run-a-verb-on-another-machine), is left out.
- **Base and landing:** with `--repo` a path on this computer, a base branch with commits no remote has is refused (`UNPUSHED_BASE`): the other machine only has what was pushed. A repo id (`--repo owner/name`) or a branch picked in the web from that machine's own repo or session means the branch as that machine has it, so nothing here is checked. Running `land` on a remote session pushes the branch and opens a PR (`publish`). The same goes for a session whose agent runs here and whose worktree is there, from the CLI, the TUI menu (**Push & open PR**) and the web. A session in an existing folder there has no branch of its own, so `land` and `sync` refuse and name that folder. A session over several repositories pushes each one that has commits, and Rove says how each went.

- **Questions, approvals and finished turns** from the remote session reach the web inbox and its alerts. Connecting, or reconnecting after a drop, does not repeat what was already waiting.
- **Pull requests:** the web client's Commit, Create PR, Push & open PR, Merge PR and checks work on a remote session. Rove on the remote machine opens and merges the PR with its own `gh` login; the list of checks is read with this computer's. The same goes for a session whose agent runs here and whose worktree is there: its branch, changes and pull request show on its row, and Land, Sync, Merge PR and renaming the branch happen on that machine. Open in editor stays in the menu with the reason it does not work.
- **A dropped link:** a request is sent once. If the link drops before the answer, or that computer stops responding for about 35 seconds, Rove says it may or may not have happened (`MACHINE_NO_ANSWER`) and does not try again.
- **A computer that is away:** a command for one of its sessions says that computer did not answer (`MACHINE_UNREACHABLE`), not that the session does not exist. The session is still there; retry once it is connected.
- **An older Rove there** answers `MACHINE_VERSION_SKEW`. Its sessions still open; without inbox support there, nothing from it reaches your inbox.

## Repos are named by id, not path

Pass a repo ID (`owner/name`, `host/owner/name`, or full remote URL) instead of a machine-specific path:

```bash
rove api add --machine narwhal --repo sma1lboy/rove --prompt "fix the flaky test"
```

- **Checkout matching:** prefers the marked primary checkout, then a clean checkout, then the first found. Forks (same root commit, different origin) require `--allow-fork`.
- **Auto-clone:** pass `--clone` to clone missing repos into `~/.rove/repos/<host>/<owner>/<name>`.
- **Primary checkout:** mark the default checkout on each machine with:

```bash
rove machine primary ~/code/rove
rove machine primary                    # list marks
rove machine primary ~/code/rove --clear
rove api repo-list --machine narwhal    # inspect remote checkouts
```

In the web composer, pick a target machine from the machine chip to list its repos, clone missing ones, or switch **Agent runs on** in the `⋯` menu.
