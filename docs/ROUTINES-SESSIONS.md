# Standing sessions and delivery

Choose whether each routine run gets a fresh worktree, reuses one standing session, or delivers straight into an existing tab.

![Routines can create a fresh worktree per run, reuse one standing session that revives between runs, or deliver straight into an existing tab](assets/automation/routines-sessions.svg)

## Deliver into an existing conversation

Send a routine's prompts into a specific tab you already have open (get its id from `rove api get-task --task-id <id>`):

```bash
rove api routine-create --repo . --name "Check progress" \
  --schedule "*/15 * * * *" --prompt "Report progress." \
  --target-task TASK_ID --target-tab tab-2
```

**Delivery pastes and submits unconditionally into that tab.** Clear the binding with `--target-task '' --target-tab ''`. Bound routines cannot set `--vendor`, `--model`, `--effort`, `--base-branch`, or `--persistent-session`. If the tab is missing or its engine exited, the run records `dispatch_failed` without creating a replacement. A bot is different: if its engine exited, the routine starts it first, unless you paused the bot.

## Standing sessions and cleanup

By default, each run creates a fresh worktree and deletes the session after a clean (`done` or `quiet`) run (uncommitted changes are saved to `refs/rove/salvage/…`, branches stay intact). Runs that report `partial`, `blocked`, or `failed` keep their session.

Use `--persistent-session` to reuse one session across runs instead (best for monitoring, not code edits):

```bash
rove api routine-create --repo . --name "CI trend" \
  --prompt "Compare this week's CI times with last week." \
  --schedule "0 9 * * MON-FRI" --persistent-session
```

Between runs, Rove stops the engine and resumes its conversation on the next run (`revived`). Add `--new-conversation` with `--persistent-session` to keep the same worktree but start a fresh conversation each run. Changing vendor, model or effort updates the standing session in place. The next run starts a new conversation in the same worktree. Switching vendors clears omitted model and effort settings. Rove also replaces a live engine in the standing tab if its protocol differs from the configured engine.

## Engine fallback

In **Routines**, open a routine and choose **Add backup**. Use **Change** to pick an engine and model, the arrows to change priority, and × to remove a row. The first row is the primary engine. Changes save immediately. **Runs** shows the engine and model for new runs and labels switches caused by quota or startup failures.

Use `rove api engine-list --status` to check engine IDs and sign-in. Set an ordered default in the file opened by `rove config`. Leave it empty to keep automatic switching off.

```json
{ "engineFallback": "codex:gpt-6.3-astra,claude:claude-sonnet-5-5,antigravity" }
```

Override that list with `rove api routine-update --id <id> --engine-fallback 'codex,claude:sonnet'`. The same flag works on creation. Use an empty string to opt out or `inherit` to restore the global list. An explicit routine vendor takes first place and its model takes precedence. List each vendor once. Scripts and routines bound to an existing tab keep their original targets.

If an engine hits its limit or fails to start, the next eligible run tries the first available engine. It keeps the routine's reasoning effort, at the nearest level that engine has; an engine with no levels runs without one. Rove sends a notice when switching, including when returning to a preferred engine. An engine becomes eligible at its quota reset, or after an hour for startup failures and limits without a known reset. If all engines are waiting, the tick is skipped. Standing routines switch in the same worktree with a fresh conversation. Choose only engines you trust with the routine's prompts and workspace.
