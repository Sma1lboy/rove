# Workflows

A workflow is a short JavaScript file that says which agents run, in what order, and what happens with their answers. An agent usually writes it on the spot. Rove runs it in the background, starts every step as a session you can open, and sends the calling session one message when it ends.

```bash
rove api workflow-run --file review-loop.js --args '{"topic":"tides"}'
```

```js
let notes = null
for (let round = 1; round <= 3; round++) {
  phase(`Round ${round}`)
  const draft = await wait(agent({ engine: "omp" }, {
    tree: "story", mode: "write", input: { topic: args.topic, notes },
    prompt: "Write story.md about the topic. If there are notes, fix exactly those.",
  }))
  const review = await wait(agent({ engine: "codex" }, {
    tree: { at: draft.head }, mode: "read", schema: "review",
    prompt: "Review story.md. BLOCK with reasons if it needs another round.",
  }))
  if (review.data.verdict !== "BLOCK") return { round, taskId: draft.taskId, head: draft.head }
  notes = review.data
}
return { rejected: notes }
```

The script runs with your account's permissions, like the agent that wrote it. It is **not a sandbox**: it can read and write files and use the network.

## Building blocks

| Call | What it does |
|---|---|
| `agent(config, task)` | Starts a session and returns a handle at once. `config` is `{ engine, model, effort, profile, machine }`, `task` is `{ tree, mode, prompt, input, schema }`. Only `engine` and `prompt` are required |
| `wait(handle)` | Waits for the report and returns `{ taskId, head, data }` |
| `parallel(items, fn)` | Runs `fn(item, index)` over a list with limited concurrency and keeps the order of the results |
| `pipe(value, [fn, …])` | Passes a value through functions one after another |
| `ask(question, options)` | Asks you in the Inbox and returns the option you picked, or your text |
| `phase(title)`, `log(text)` | Label the run in `workflow-status` |
| `budget({ parallel, agents })` | Lowers the limits for this run |
| `args` | The value of `--args` |

- `tree: "name"` makes a worktree on first use and shares it later, one writer at a time. `tree: { at: commit }` makes a new worktree at that commit.
- `mode: "write"` requires committed work. `mode: "read"`, the default, asks the session to change nothing, but does not enforce it.
- `schema` is `"review"` or a shape such as `{ title: "string", tags: ["string"], "note?": "string" }`. An answer that does not fit is sent back once.
- A session that fails, is lost or gives an unusable answer pauses the run with the reason. The script never sees it as a review verdict.

## Limits

| Limit | Default | Change it |
|---|---|---|
| Agents at once | 16, or the number of CPU cores minus 2 if that is lower | `workflow.maxParallel` in `state.json` |
| `agent()` calls per run | 100 | `workflow.maxAgents` in `state.json` |
| Entries in one `parallel` or `pipe` | 4096 | Fixed |

At the call limit Rove ends the script, lets started sessions finish, and pauses the run with its results; raise the limit and resume. There is no limit on time or tokens. A script that neither starts nor awaits anything for 30 minutes is ended.

## Follow, stop and continue a run

```bash
rove api workflow-status                          # recent runs
rove api workflow-status --run <id>               # each step, its session, reason and result
rove api workflow-stop --run <id> [--step <step>]
rove api workflow-resume --run <id> [--file changed.js]
```

Runs are saved in `~/.rove/workflows/runs`, and a daemon restart continues them. `workflow-resume` continues a run that is paused, stopped or failed.

To continue, Rove runs the script again from the top. A step with the same place and input returns its saved result, and `Date.now()` and `Math.random()` return their earlier values. After the first step you changed, reading steps run anew.

Rove checks a `write` step that ran before against its old session, report, commit and uncommitted files. With the same input and commit it keeps the old result. With a changed input, a new session goes on in the same worktree. If the worktree is not what the run recorded, or a report was lost, the run pauses and says what is there. Look, then resume to go on.

Files, network calls and commands in the script itself run again on every resume. Leave work that must happen once to an agent.

The four commands work only as `rove api` on the computer whose daemon runs the workflow, not through `batch`, MCP, a bridge or `--machine`.

## See also

- [Orchestrating many agents](ORCHESTRATION.md)
- [Drive sessions](API-DRIVE.md)
