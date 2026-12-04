# Routines

Run prompts or shell scripts automatically on a schedule or when events arrive. Every engine run is a normal Rove session you can open, inspect, and continue.

**Routines launch agents or shell commands unattended under your account.** While any routine is enabled, the daemon stays awake after you close Rove.

![The Routines page: three scheduled prompts with their repo, cron expression and next run, and the selected routine's prompt, precheck and run history in the detail box below](assets/routines.png)

## Create your first routine

### From the TUI or web

1. Press `ctrl+a` `2` (or click **Routines** in the sidebar) to open the page.
2. Press `n` (or click **New routine**). Fill in **name**, **workspace**, **deliver to**, **prompt**, and either a **schedule** (cron) or an **event** trigger.
3. Press `s` (or click **Run now**) to test it once right away without shifting the next scheduled run.
4. Press `enter` (or click a run) to open the session it created.

![The New routine composer: name, repo picker and prompt above five labelled cron cells, with the hour cell selected and the schedule restated underneath as "weekdays at 12:00 · in 2d · Mon 12:00"](assets/routines-composer.png)

The web detail panel lets you change engine, model, and effort via **Change**. All other edits (`--precheck`, `--base-branch`, `--grace`, `--persistent-session`, `--new-conversation`, `--enabled false` to pause) use `rove api routine-update`.

![Walking the routines, pausing one, and composing a new one as the cron preview follows each cell](assets/routines.gif)

<video controls playsInline preload="metadata" poster="assets/routines.png" style={{ width: "100%" }}>
  <source src="assets/routines.mp4" type="video/mp4" />
  Your browser cannot play this video. [Download the full-quality MP4](assets/routines.mp4).
</video>

### From the CLI

```bash
rove api routine-create --repo . \
  --name "Nightly dependency audit" \
  --prompt "Audit dependencies for advisories and open a branch with safe upgrades." \
  --schedule "0 3 * * *" \
  --precheck "git log --since=24.hours --oneline | grep -q ."

rove api routine-list
rove api routine-run-now --id <id>          # runs now, skips precheck
rove api routine-runs --id <id>             # run history, newest first
```

Pass `--prompt-file -` with a single-quoted heredoc when your prompt contains backticks or `$vars`.

Use `--no-repo` instead of `--repo` for routines without a repository (such as a morning summary). Each run works in `<home>/.rove/routines/<id>/` with no worktree or branch.

Pin an engine, model, or reasoning level with `--vendor`, `--model`, and `--effort` (clear pins with `--model ''` / `--effort ''`). Full flag list: `rove api schema --group routine` or [rove api](API-TRACKING.md#routine).

## Manage routines

Keys on the Routines page: `j`/`k` move, `n` create, `e` pause or resume, `s` run now, `d` delete, `r` refresh, `enter` open the latest run's session, `esc` or `q` close.

**Deleting a routine deletes its run history (capped at 100 runs) but keeps any sessions it already created.** Routine sessions stay out of the sidebar; list their ids with `rove api routine-runs --id <id>` before deleting if you want to remove them with `rove api delete --task-id <id>`.

## In this section

- [Schedules and missed runs](ROUTINES-SCHEDULE.md)
- [Precheck](ROUTINES-PRECHECK.md)
- [Script routines](ROUTINES-SCRIPT.md)
- [Run outcomes and reports](ROUTINES-REPORTS.md)
- [Standing sessions and delivery](ROUTINES-SESSIONS.md)
- [Events and webhooks](ROUTINES-EVENTS.md)
- [Inbox for outside agents](ROUTINES-INBOX.md)

## See also

- [rove api](API-TRACKING.md#routine)
- [The TUI](TUI-PAGES.md#routines-ctrla-2)
- [Concepts](CONCEPTS.md)
