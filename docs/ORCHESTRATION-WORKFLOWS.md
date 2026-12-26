# Workflows

A workflow is a short JavaScript file that says which agents run, in what order, and what happens with their answers. An agent usually writes it on the spot. Rove runs it in the background, starts every step as a session you can open, and sends the calling session one message when it ends.

This one checks a list of pages. Each page is read, then another engine tries to disprove what was found, and no page waits for the slowest one. Save it as `check-pages.js` and run:

```bash
rove api workflow-run --file check-pages.js --args '{"pages":["docs/a.md","docs/b.md"]}'
```

```js
export const meta = { name: "check-pages", description: "Find wrong statements in the docs", phases: ["Check", "Report"] }

const PROBLEMS = {
  type: "object",
  required: ["problems"],
  properties: { problems: { type: "array", items: { type: "string" } } },
}

phase("Check")
const checked = await pipeline(
  args.pages,
  (page) => agent(`Compare ${page} with the code. List statements that are wrong.`, { label: `read ${page}`, schema: PROBLEMS }),
  (found, page) =>
    found.problems.length === 0
      ? found
      : agent(`Try to disprove these problems in ${page}. Return only the real ones.`, {
          label: `verify ${page}`,
          engine: "codex",
          input: found.problems,
          schema: PROBLEMS,
        }),
)
const unchecked = args.pages.filter((_, i) => checked[i] === null)
const problems = checked.flatMap((one) => one?.problems ?? [])
if (problems.length === 0) return { problems, unchecked }

phase("Report")
return { report: await agent("Write a short report, worst problem first.", { input: problems }), unchecked }
```

`engine` is an id from `rove api engine-list`; the `agy` CLI, for example, is `antigravity`. Model ids depend on how you set up that engine, so use one that engine lists. Without `engine`, `agent(prompt)` uses the engine of the session that started the run, or your default engine. Without `model`, the engine uses its default model, not the one of the session that started the run. A later step in the same `tree` instead starts on the model and effort of the session that opened the tree; on another engine it takes only the nearest effort level. Set `model` and `effort` on that step to choose them yourself.

## Permissions

The script runs with your account's permissions, like the agent that wrote it. It is **not a sandbox**: it can read and write files, run commands and use the network. Rove does not ask before each step.

Each session uses the permission settings you already have for its engine. A script cannot raise them.

## Building blocks

| Call | What it does |
|---|---|
| `await agent(prompt, options)` | Starts a session and returns its answer: text, or the checked value with `schema`. Options: `label`, `phase`, `schema`, `input`, `engine`, `model`, `effort`, `profile`, `machine`, `mode`, `tree`, `isolation: "worktree"` |
| `await parallel([() => agent(…), …])` | Runs different jobs at the same time and returns their results in order |
| `await pipeline(items, stage1, stage2, …)` | Sends each item through the stages by itself. A stage gets `(previous result, original item, index)` |
| `agent(config, task)` | The older form. Starts a session and returns a handle at once. `config` is `{ engine, model, effort, profile, machine }`, `task` is `{ tree, mode, prompt, input, schema }`. Only `engine` and `prompt` are required |
| `wait(handle)` | Waits for the report of the older form and returns `{ taskId, head, data }` |
| `parallel(items, fn)` | Runs `fn(item, index)` over a list with limited concurrency and keeps the order of the results. An error ends the run |
| `pipe(value, [fn, …])` | Passes a value through functions one after another |
| `ask(question, options)` | Asks you in the Inbox and returns the option you picked, or your text; `null` if you skip the question |
| `phase(title)`, `log(text)` | Label the steps that follow and add a line in `workflow-status`. In a branch, `phase` applies to that branch only |
| `export const meta = { name, description, phases }` | Optional first statement; names the run in `workflow-status` |
| `budget({ parallel, agents })` | Lowers the limits for this run |
| `args` | The value of `--args` |

- `tree: "name"` makes a worktree on first use and shares it later, one writer at a time. `tree: { at: commit }` makes a new worktree at that commit. Without `tree`, every step gets a new worktree; `isolation: "worktree"` says so explicitly and sets `mode` to `"write"`.
- `mode: "write"` requires committed work. `mode: "read"`, the default, asks the session to change nothing, but does not enforce it.
- `schema` is standard [JSON Schema](https://json-schema.org), `"review"`, or a shape such as `{ title: "string", tags: ["string"], "note?": "string" }`. An answer that does not fit is sent back once. Rove refuses a remote `$ref`, `pattern` and keywords it does not check.

### When a step fails

| What happened | `agent(prompt)` | `agent(config, task)` |
|---|---|---|
| The session reported `failed`, `blocked` or `partial`, its answer still did not fit, or its work was not committed | Throws an error. `parallel([…])` and `pipeline` give `null` for that entry and go on | Pauses the run |
| The engine is not installed or signed in, or refused the model; a `read` session ended without a report | The same | Pauses the run |
| You stopped the step, the engine's quota is used up, a `write` session ended without a report, or Rove cannot tell whether a session started | Pauses the run | Pauses the run |

The reason is in `workflow-status` each time. A wrong call, such as an unknown option, ends the run.

## Limits

| Limit | Default | Change it |
|---|---|---|
| Agents at once | 16, or the number of CPU cores minus 2 if that is lower | `workflow.maxParallel` in `state.json` |
| `agent()` calls per run | 100 | `workflow.maxAgents` in `state.json` |
| Entries in one `parallel`, `pipeline` or `pipe` | 4096 | Fixed |

Sessions of steps you later changed still count. At the call limit Rove ends the script, lets started sessions finish, and pauses the run with its results; raise the limit and resume. There is no limit on time or tokens, and none of these limits counts what an agent does: a command that may run only once needs its own guard where it runs. A script that neither starts nor awaits anything for 30 minutes is ended.

## Follow, stop and continue a run

```bash
rove api workflow-status                          # recent runs
rove api workflow-status --run <id>               # each step, its session, reason and result
rove api workflow-stop --run <id> [--step <step>]
rove api workflow-resume --run <id> [--file changed.js]
```

Runs are saved in `~/.rove/workflows/runs`, and a daemon restart continues them. `workflow-resume` continues a run that is paused, stopped or failed. After a failure it tries again only the step whose error the script did not catch; a failure that was caught or became `null` stays.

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
