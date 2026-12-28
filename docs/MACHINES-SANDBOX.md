# Cloud sandboxes (E2B and Daytona)

Run a session's files and commands in a cloud sandbox while the agent stays on your computer. Use one when a build or test run is too heavy for your machine.

![Multiple local sessions share one cloud sandbox for files and commands, and billing for a running sandbox stops when it closes with its session or goes unused for an hour](assets/automation/machines-sandbox.svg)

**A running sandbox costs money**, billed by [E2B](https://e2b.dev) or [Daytona](https://www.daytona.io) to your own account. Rove closes or stops one [after an hour without use](MACHINES-SANDBOX-IDLE.md).

## Connect

Paste your API key in **Connectors → E2B** or **Connectors → Daytona**, or run one of these:

```bash
rove machine sandbox login e2b
rove machine sandbox login daytona
```

Rove also reads `E2B_API_KEY` and `DAYTONA_API_KEY` from the environment or `~/.env`.

## Start a session in one

In the web client, open the machine chip of a new session and pick **New E2B sandbox** or **New Daytona sandbox**. From a shell:

```bash
rove api add --sandbox daytona --repo sma1lboy/rove --prompt "update the docs"
```

The session waits under **Starting** while the sandbox opens, and you can go on working. If the start fails, the reason stays there with **Retry** and **Remove**.

The TUI cannot pick a sandbox yet.

## Share one between sessions

```bash
rove machine sandbox new e2b      # prints its alias, e.g. e2b-i8f3k2ab
rove api add --workspace-on e2b-i8f3k2ab --clone --repo sma1lboy/rove --prompt "fix the flaky test"
rove machine sandbox list
rove machine sandbox close e2b-i8f3k2ab
```

**Closing a sandbox deletes everything left inside it.** Push what you want to keep.

## Private repositories

By default a sandbox gets no GitHub token: only public repositories clone, and nothing can be pushed. To allow it, turn it on in the connector or run:

```bash
rove machine sandbox github allow
```

New sandboxes then get your `gh` token. **Anyone with access to the sandbox can read it.** `deny` turns it off again.

## See also

- [When a sandbox closes](MACHINES-SANDBOX-IDLE.md)
- [Daytona sizes and network](MACHINES-SANDBOX-DAYTONA.md)
- [Agent here, work there](MACHINES-WORKSPACE.md)
