# Run a workflow

A workflow is a JavaScript file you write for this one job. Rove runs it in the background,
starts every `agent()` as a real session the user can open, saves each result, and sends you one
message at the end. How to write one, with every call and an example: `workflow-authoring.md`. Read that first.

```bash
rove api workflow-run --args '{"files":["a.md","b.md"]}' --file - <<'EOF_JS'
const notes = await parallel(args.files.map((file) => () => agent(`Read ${file}. List its open questions.`, { label: file })))
const missing = args.files.filter((_, i) => notes[i] === null)
const found = notes.filter((note) => note !== null)
if (found.length === 0) throw new Error("no file could be read")
return { answer: await agent("Merge these into one list without repeats.", { label: "merge", input: found }), missing }
EOF_JS
```

It prints a size estimate on stderr and `{ runId, status, limits }` on stdout. Then end your
turn. `[ROVE WORKFLOW] <runId> done|failed|paused` arrives in this tab with the result or reason.

The script and its agents have your own permissions: it is **not a sandbox**. It can read and write
files, run commands and use the network. Each session keeps the user's permission settings for its
engine; a script cannot raise them. `mode: "read"` only tells a session not to change anything, it
does not lock files.

## Limits

16 agents at once (fewer on a small computer) and 100 `agent()` calls per run. The user can change
both: `workflow.maxParallel` and `workflow.maxAgents` in the file `rove config --path` prints. Ask
before you do. At the call limit the script is
ended, sessions already started finish, and the run pauses with every result kept. One `parallel` or `pipeline` list, or `pipe` chain, holds at most 4096 entries. Runs have
no time or token limit, but a script that neither starts nor awaits anything for 30 minutes is ended.

## Watch, stop, continue

```bash
rove api workflow-status --run <id>              # every step: label, phase, session, status, reason, result
rove api workflow-stop --run <id> [--step <step>]
rove api workflow-resume --run <id> [--file changed.js] [--args JSON]
```

- A daemon restart continues the run on its own. `workflow-resume` continues one that is paused,
  stopped or failed. After a failure it tries again only the step whose error the script did not catch. A failure
  that was caught or became `null` stays.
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
