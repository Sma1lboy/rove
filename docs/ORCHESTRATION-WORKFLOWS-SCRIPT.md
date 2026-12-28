# Write a workflow script

A workflow script is plain JavaScript with a few calls added. `await` and `return` work at the top level. There are no imports and no type annotations.

![Three pages go through read and verify independently, so the first page is verified while the last is still being read](assets/automation/workflow-pipeline.svg)

## Example: check a list of pages

Each page is read, then Codex tries to disprove what was found. No page waits for the slowest one.

```js
const PROBLEMS = {
  type: "object",
  required: ["problems"],
  properties: { problems: { type: "array", items: { type: "string" } } },
}

return pipeline(
  args.pages,
  (page) => agent(`Compare ${page} with the code. List wrong statements.`, { label: `read ${page}`, schema: PROBLEMS }),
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
```

```bash
rove api workflow-run --file check-pages.js --args '{"pages":["docs/a.md","docs/b.md"]}'
```

## Calls

| Call | What it does |
|---|---|
| `await agent(prompt, options)` | Starts a session and returns its answer |
| `await parallel([() => agent(…), …])` | Runs jobs at once, keeps the order of results |
| `await pipeline(items, stage1, stage2, …)` | Sends each item through the stages by itself |
| `await ask(question, options)` | Asks you in the Inbox; `null` if you skip it |
| `phase(title)`, `log(text)` | Label steps and add lines in `workflow-status` |
| `budget({ parallel, agents })` | Lowers the limits for this run |
| `args` | The value of `--args` |

A pipeline stage gets `(previous result, original item, index)`. To name the run, make this the first statement: `export const meta = { name, description, phases }`.

## Options of `agent`

| Option | Default | What it does |
|---|---|---|
| `label`, `phase` | None | Names shown in `workflow-status` |
| `input` | None | Data handed over with the prompt |
| `schema` | Text answer | Shape the answer must have |
| `engine` | The calling session's, or your default | Id from `rove api engine-list` |
| `model`, `effort`, `profile` | The engine's own | Model, effort, [engine profile](ENGINES-PROFILES.md) |
| `machine` | This one | [Machine](MACHINES.md) to run on |
| `mode` | `"read"` | `"write"` requires committed work |
| `tree` | A new worktree | Name of a worktree steps share |

- **`mode: "read"` is a request, not a lock.** The session is told to change nothing.
- **`tree: "fix"`** makes a worktree on first use and shares it with later steps, one writer at a time. `tree: { at: commit }` starts a new one at that commit. A later step in the same tree starts on the model and effort of the session that opened it.
- **`isolation: "worktree"`** asks for a new worktree and sets `mode` to `"write"`.
- **`schema`** takes [JSON Schema](https://json-schema.org), `"review"`, or a shape such as `{ title: "string", "note?": "string" }`. An answer that does not fit is sent back once.

## When a step fails

| What happened | What the script sees |
|---|---|
| Reported failed, did not fit, or left work uncommitted | An error; `null` in `parallel` and `pipeline` |
| Engine missing, signed out, or refused the model | The same |
| Quota used up, or you stopped the step | Nothing: the run pauses |
| A `write` step ended without a report | Nothing: the run pauses |

`workflow-status` gives the reason each time. A wrong call, such as an unknown option, ends the run.

## The older form

`agent(config, task)` starts a session and returns a handle at once; `wait(handle)` returns `{ taskId, head, data }`. `config` takes `engine` (required), `model`, `effort`, `profile` and `machine`. `task` takes `prompt` (required), `tree`, `mode`, `input` and `schema`. Any failure of such a step pauses the run. `parallel(items, fn)` and `pipe(value, [fn, …])` belong to this form.

## See also

- [Workflows](ORCHESTRATION-WORKFLOWS.md)
- [Continue a workflow](ORCHESTRATION-WORKFLOWS-RESUME.md)
