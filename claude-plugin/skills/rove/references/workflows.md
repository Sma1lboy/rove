# Workflows

A workflow is a JavaScript file you write for this one job. Rove runs it in the background,
starts every `agent()` as a real session the user can open, saves each result, and sends you one
message at the end. Use it when the order matters: write, review, send back, hand over, or the
same steps over a list. For one task use `add`; for attempts at one prompt use `add --count`.

```bash
rove api workflow-run --args '{"topic":"tides"}' --file - <<'EOF_JS'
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
EOF_JS
```

A complete example: DeepSeek writes, GPT reviews, and after three rejections GPT takes over in the same
worktree and a new GPT session checks it. Only `PASS` counts. Model ids depend on the user's own engine
setup: check `rove api engine-list` for engines (`agy` is `antigravity`), and replace the OMP model id with
one the user has. Without `model`, the engine uses its default, but a later step in
the same `tree` takes the model and effort of the session that opened it (on another engine, only the
nearest effort). Set both on the step to choose.

It prints a size estimate on stderr and `{ runId, status, limits }` on stdout. Then end your
turn. `[ROVE WORKFLOW] <runId> done|failed|paused` arrives in this tab with the result or reason.

## What a script can call

| Call | Does |
|---|---|
| `agent({ engine, model, effort, profile, machine }, { tree, mode, prompt, input, schema })` | Starts a session and returns a handle at once. Only `engine` (an id from `rove api engine-list`) and `prompt` are required. |
| `await wait(handle)` | `{ taskId, head, data }`: the session, its commit, and its answer (text, or JSON with `schema`). |
| `await parallel(items, async (item, i) => …)` | Runs the function over a list, at most `parallel` at once. Results keep the order of the list. |
| `await pipe(value, [fn, …])` | Passes the value through the functions, one after another. |
| `await ask(question, options)` | Asks the user in Rove and returns the option they picked, or the text they typed. |
| `phase(title)`, `log(text)` | Show up in `workflow-status`. |
| `budget({ parallel, agents })` | Lowers the limits for this run. It cannot raise them. |
| `args` | The value of `--args`. |

- `tree: "name"`: the first use makes a worktree, later uses share it one writer at a time.
  `tree: { at: draft.head }` is a new worktree at that commit, right for a reviewer. No `tree`:
  a worktree of its own.
- `mode: "write"` means the session must commit; uncommitted files are sent back once.
  `mode: "read"` (the default) only tells the session not to change anything. It does not lock files.
- `schema` is `"review"` (`verdict` PASS, WARN or BLOCK, `summary`, `findings`) or a shape such as
  `{ title: "string", tags: ["string"], "note?": "string", size: "small|large" }`.
- An answer that does not fit gets one request to fix it. If it still does not fit, or the session
  fails, is lost or reports `blocked`, the run pauses with the reason. That is never a review verdict.
- Write plain JavaScript with top-level `await` and `return`, no `import`. The script and its agents
  have your own permissions: it is **not a sandbox**. It can read and write files, run commands and use
  the network. Each session keeps the user's permission settings for its engine; a script cannot raise them.

## Limits

16 agents at once (fewer on a small computer) and 100 `agent()` calls per run. The user can change
both: `workflow.maxParallel` and `workflow.maxAgents` in the file `rove config --path` prints. Ask
before you do. At the call limit the script is
ended, sessions already started finish, and the run pauses with every result kept. One `parallel` list or `pipe` chain holds at most 4096 entries. Runs have
no time or token limit, but a script that neither starts nor awaits anything for 30 minutes is ended.

## Watch, stop, continue

```bash
rove api workflow-status --run <id>              # every step: session, status, reason, result
rove api workflow-stop --run <id> [--step <step>]
rove api workflow-resume --run <id> [--file changed.js] [--args JSON]
```

- A daemon restart continues the run on its own. `workflow-resume` continues one that is paused,
  stopped or failed.
- The script then runs again from the top. A step at the same place with the same input returns its
  saved result, and `Date.now()` and `Math.random()` return what they returned before. After the first
  changed step, reading steps run anew; the old sessions stay listed as `superseded`.
- A `write` step that ran before is checked first: its old session, report, commit and uncommitted
  files. Same input, reported done, same commit: the old result is kept. Changed input: a new session
  goes on in the same worktree with the old report. No report from the old step, or a worktree that is not
  as recorded: the run pauses and says what is there; look, then resume.
- Before a changed `write` step starts again, Rove also looks for pull requests of the old session: the ones
  on its Rove row, and GitHub links in its report. If there are any, the run pauses and lists them with their
  state. Look, then resume. A changed step that made only local commits goes on without asking.
- Rove **cannot see** other outside actions: messages, deployments, or a pull request that is neither on the
  row nor in the report. Have a publishing agent put the link in `report --evidence`, and give publishing its
  own last step and leave it unchanged.
- Files, network calls and commands in the script itself **do run again**. Leave such work to an agent.
- Before a session is started again, Rove looks for the one it already started. If it cannot tell,
  the run pauses: check that session's commits and pull requests, then resume.
- These four commands work only as `rove api` on the computer whose daemon runs the workflow, not
  through `batch`, MCP, a bridge or `--machine`. An `agent()` can still run elsewhere with `machine`.
