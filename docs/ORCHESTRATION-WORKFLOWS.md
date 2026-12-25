# Workflows

A workflow is a short JavaScript file that says which agents run, in what order, and what happens with their answers. An agent usually writes it on the spot. Rove runs it in the background, starts every step as a session you can open, and sends the calling session one message when it ends.

This one has DeepSeek write a story and GPT review it. After three rejections GPT takes over in the same worktree, and a new GPT session checks the result. Only `PASS` counts. Save it as `review-loop.js` and run:

```bash
rove api workflow-run --file review-loop.js --args '{"topic":"tides"}'
```

```js
const writer = {
  engine: "omp",
  model: "magpie/fireworks/accounts/fireworks/models/deepseek-v4p1-flash-1017",
  effort: "low",
}
const reviewer = { engine: "codex" }

const write = (config, notes) =>
  wait(agent(config, {
    tree: "story", mode: "write", input: { topic: args.topic, notes },
    prompt: "Write story.md about the topic. If there are notes, fix exactly those.",
  }))
const review = async (draft) =>
  (await wait(agent(reviewer, {
    tree: { at: draft.head }, mode: "read", schema: "review", input: { topic: args.topic },
    prompt: "Review story.md: is it correct, on topic and a story? PASS only if it is ready, else BLOCK with reasons.",
  }))).data

let notes = null
for (let round = 1; round <= 3; round++) {
  phase(`Round ${round}`)
  const draft = await write(writer, notes)
  const check = await review(draft)
  if (check.verdict === "PASS") return { passed: true, by: writer.engine, round, ...draft }
  notes = check
}
phase("Takeover")
const draft = await write(reviewer, notes)
const check = await review(draft)
return { passed: check.verdict === "PASS", by: reviewer.engine, ...draft, check }
```

`engine` is an id from `rove api engine-list`; the `agy` CLI, for example, is `antigravity`. Model ids depend on how you set up that engine, so replace the DeepSeek id with the one your OMP lists. Without `model`, the engine uses its default. A later step in the same `tree` instead starts on the model and effort of the session that opened the tree; on another engine it takes only the nearest effort level. Set `model` and `effort` on that step to choose them yourself.

## Permissions

The script runs with your account's permissions, like the agent that wrote it. It is **not a sandbox**: it can read and write files, run commands and use the network. Rove does not ask before each step.

Each session uses the permission settings you already have for its engine. A script cannot raise them.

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

Sessions of steps you later changed still count. At the call limit Rove ends the script, lets started sessions finish, and pauses the run with its results; raise the limit and resume. There is no limit on time or tokens. A script that neither starts nor awaits anything for 30 minutes is ended.

## Follow, stop and continue a run

```bash
rove api workflow-status                          # recent runs
rove api workflow-status --run <id>               # each step, its session, reason and result
rove api workflow-stop --run <id> [--step <step>]
rove api workflow-resume --run <id> [--file changed.js]
```

Runs are saved in `~/.rove/workflows/runs`, and a daemon restart continues them. `workflow-resume` continues a run that is paused, stopped or failed.

To continue, Rove runs the script again from the top. A step with the same place and input returns its saved result, and `Date.now()` and `Math.random()` return their earlier values. After the first step you changed, reading steps run anew.

Rove checks a `write` step that ran before against its old session, report, commit and uncommitted files:

| What Rove finds | What it does |
|---|---|
| Same input, reported done, and the same commit is still there or its pull request was merged and the worktree removed | Keeps the old result, even if the step moved in the script |
| Changed input, and the old session has a pull request | Pauses and lists the pull requests with their state. Look, then resume to go on |
| Changed input, old step reported done, worktree as recorded, no pull request known | A new session goes on in the same worktree and gets the old report |
| No report from the old step, or a worktree that is not as recorded | Pauses and shows what is there. Look, then resume to go on |

Rove knows the pull requests on a session's row and the GitHub links in its report. It asks once for each pull request, and again if its state changed while the run was paused.

Rove **cannot see** anything else an agent did outside the worktree: a message, a deployment, or a pull request that is neither on the row nor in the report. If you change a step that did one of those and reported done, its new session is told what the old one reported, but nothing stops it from doing it again. Have the agent put links in `report --evidence`, give publishing its own last step, and leave that step unchanged.

Files, network calls and commands in the script itself run again on every resume. Leave work that must happen once to an agent.

The four commands work only as `rove api` on the computer whose daemon runs the workflow, not through `batch`, MCP, a bridge or `--machine`.

## See also

- [Orchestrating many agents](ORCHESTRATION.md)
- [Drive sessions](API-DRIVE.md)
