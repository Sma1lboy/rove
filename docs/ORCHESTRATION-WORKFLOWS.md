# Workflows

A workflow is a short JavaScript file that says which agents run, in what order, and what happens with their answers. Use one when the steps are known up front: review with two engines, then merge the findings.

![A workflow script starts a Claude session and a Codex session at the same time, a third session merges both answers, and your session gets one message](assets/automation/workflow-run.svg)

**A script is not a sandbox.** It runs with your account's permissions, like the agent that wrote it: it can read and write files, run commands and use the network. Rove does not ask before each step. Each session keeps the permission settings you already have for its engine.

## Ask for one

With the [Rove skill](QUICKSTART.md#install-the-agent-skill) installed, tell any agent:

> Use a workflow: have Claude and Codex each look for bugs in `src/auth`, then merge the two lists.

The agent writes the script and starts it. You get one message when it ends.

## Write one yourself

Save this as `review.js`:

```js
const found = await parallel([
  () => agent("Find bugs in src/auth. Give file and line.", { label: "claude", engine: "claude" }),
  () => agent("Find bugs in src/auth. Give file and line.", { label: "codex", engine: "codex" }),
])
return agent("Merge these lists. Worst bug first, no duplicates.", { label: "merge", input: found })
```

Run it inside the repository:

```bash
rove api workflow-run --file review.js
```

The command returns a run id at once. Every step is a normal session you can open, in a worktree of its own.

## Follow and stop a run

```bash
rove api workflow-status                          # recent runs
rove api workflow-status --run <id>               # each step, its session and its result
rove api workflow-stop --run <id>                 # stop it all
rove api workflow-stop --run <id> --step <step>   # stop one step
```

A daemon restart does not lose a run. To go on after a stop or a failure, see [Continue a workflow](ORCHESTRATION-WORKFLOWS-RESUME.md).

## Limits

| Limit | Default | Change it |
|---|---|---|
| Agents at once | 16, or CPU cores minus 2 if lower | `workflow.maxParallel` in `state.json` |
| `agent()` calls per run | 100 | `workflow.maxAgents` in `state.json` |
| Items in one `parallel` or `pipeline` | 4096 | Fixed |

At the call limit Rove lets the started sessions finish and pauses the run. Raise the limit, then resume. **There is no limit on time or tokens.** A script that starts nothing and waits for nothing for 30 minutes is ended.

Workflows are controlled on the computer that runs them: not through `--machine`, `batch` or MCP.

## See also

- [Write a workflow script](ORCHESTRATION-WORKFLOWS-SCRIPT.md): every call and option
- [Continue a workflow](ORCHESTRATION-WORKFLOWS-RESUME.md)
- [Fan out and fan in](ORCHESTRATION-FAN-OUT.md): the same without a script
