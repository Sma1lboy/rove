# Routines

Run prompts or shell scripts automatically on a schedule or when events arrive. Every engine run is a normal Rove session you can open, inspect, and continue.

**Routines launch agents or shell commands unattended under your account.** While any routine is enabled, the daemon stays awake after you close Rove.

![The Routines page: three scheduled prompts with their repo, cron expression and next run, and the selected routine's prompt, precheck and run history in the detail box below](assets/routines.png)

## Create your first routine

### From the TUI or web

1. Press `ctrl+a` `2` (or click **Routines** in the sidebar) to open the page.
2. Press `n` (or click **New routine**). Fill in **name**, **REPO** (workspace), **deliver to**, **prompt**, and either a **schedule** or an **event** trigger.
3. Press `s` (or click **Run now**) to test it once right away without shifting the next scheduled run.
4. Press `enter` (or click a run) to open the session it created.

![The New routine composer: name, repo picker and prompt above five labelled cron cells, with the hour cell selected and the schedule restated underneath as "weekdays at 12:00 · in 2d · Mon 12:00"](assets/routines-composer.png)

On the web, pick how often it runs (weekdays, every day, weekly, monthly or every few hours) and a time. **Custom** takes a five-field cron expression and says which part is wrong when it cannot run. Below the choice you see the next three runs. They follow the clock of the computer Rove runs on, which is named there, not the clock of the phone or browser you are using. A schedule the choices cannot express opens under **Custom** as it was written, and saving without touching it leaves it unchanged. To change only the time, click the schedule in the routine's details.

A run shown as **sent to a session** means the prompt reached a session, not that the work is done. Open the run to see how it went.

Each new Git worktree resolves a local `--base-branch` at run time using the [same upstream check as session creation](./API-CREATE.md#create). A routine that reuses an existing worktree keeps its checkout.

Pick the engine, model and effort on the web when you create the routine. The web detail panel lets you edit name, prompt, and schedule via **Edit**, pause or resume via **Pause** / **Enable**, and change engine, model, effort, and backups via **Change** / **Add backup**. All other edits (`--precheck`, `--base-branch`, `--grace`, `--persistent-session`, `--new-conversation`, `--scrub-env`, `--env-allow`) use `rove api routine-update`.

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

## Environment isolation

By default, routines stay backward-compatible and inherit your host environment, while **always** stripping the routine's own `webhook.secret` and internal Rove authentication tokens (such as `ROVE_WEB_TOKEN`, `ROVE_WEBHOOK_SECRET`, and `ROVE_GATEWAY_KEY_*`) before spawning any subprocess.

To stop an unattended routine from inheriting cloud keys, database passwords, or unrelated API tokens, enable `--scrub-env` and optionally allow only the exact variable names it needs:

```bash
rove api routine-create --repo . \
  --name "Triage public issues" \
  --prompt "Summarize new issues opened in the last 24h." \
  --schedule "0 9 * * *" \
  --scrub-env \
  --env-allow GITHUB_TOKEN,AWS_REGION
```

- `--scrub-env` strips sensitive credential variables (`*_SECRET*`, `*_TOKEN*`, `*_API_KEY*`, `*_PASSWORD*`, `*_PRIVATE_KEY*`, `*_ACCESS_KEY*`, `*_CREDENTIAL*`, `AWS_*`, `GITHUB_TOKEN`, `GH_TOKEN`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `PGPASSWORD`, `DATABASE_URL`, etc.) from prechecks, `--script` commands, and routine session launches.
- Baseline system variables (`PATH`, `HOME`, `USER`, `SHELL`, `LANG`, `TERM`, etc.) and operational `ROVE_*` variables (`ROVE_HOME_DIR`, `ROVE_TASK_ID`, `ROVE_EVENT_*`, `ROVE_WEBHOOK_EVENT`, etc.) are always kept.
- `--env-allow VAR1,VAR2` keeps exact listed variable names and takes precedence over scrub patterns (internal Rove auth secrets and `webhook.secret` remain blocked). If your engine authenticates through an API key env var rather than a local login, include that variable in `--env-allow`.
- Toggle or clear later with `rove api routine-update --id <id> --scrub-env=false` or `--env-allow ''`.

## Manage routines

Keys on the Routines page: `j`/`k` move, `n` create, `e` pause or resume, `s` run now, `d` delete, `r` refresh, `enter` open the latest run's session, `esc` or `q` close.

Press `/` to filter the list by name, workspace, trigger, or engine (words in any order, letters in order). `↑`/`↓` move through the matches while you type. `enter` keeps the filter so the keys above act on the matching routines; `esc` clears it, and `esc` again closes the page.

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
