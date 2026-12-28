# Continue a workflow

Resume a workflow that paused, stopped or failed. Steps that finished keep their answers and do not run again.

![Resuming a workflow: steps that finished return their saved answers, the changed step and everything after it runs again](assets/automation/workflow-resume.svg)

```bash
rove api workflow-status --run <id>                   # why it stopped
rove api workflow-resume --run <id>                   # go on
rove api workflow-resume --run <id> --file changed.js # go on with a changed script
```

**Rove runs the script again from the top.** Files, network calls and commands in the script itself run again on every resume. Give work that must happen once to an agent.

## What runs again

- A step with the same place and input returns its saved answer.
- From the first step you changed, reading steps run again.
- After a failure, Rove retries only the step whose error the script did not catch. A failure that became `null` stays `null`.
- `Date.now()` and `Math.random()` return their earlier values.

## Steps that wrote code

Before it repeats a `write` step, Rove looks at the old session, its report, its commit and its worktree:

| What Rove finds | What it does |
|---|---|
| Same input, commit still there or merged | Keeps the old result |
| Changed input, and the old session has a pull request | Pauses and lists the pull requests |
| Changed input, reported done, worktree unchanged | Goes on in the same worktree |
| No report, or the worktree changed | Pauses and shows what is there |

When it pauses, look at what it lists, then resume again to go on.

## Publish once

**Rove cannot see what an agent did outside the worktree**, such as a message or a deployment. If you change a step that did one of those, its new session is told what the old one reported, but nothing stops it from doing it again.

- Give publishing its own last step, and leave that step unchanged.
- Tell the agent to put links in `rove api report --evidence`. Rove reads GitHub pull request links from there.

## See also

- [Workflows](ORCHESTRATION-WORKFLOWS.md)
- [Write a workflow script](ORCHESTRATION-WORKFLOWS-SCRIPT.md)
- [Report back](ORCHESTRATION-REPORTS.md)
