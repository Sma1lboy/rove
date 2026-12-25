# Issues, routines and GitHub

Verbs for managing local Kanban issues, GitHub work items, scheduled or event-driven routines, and per-machine GitHub auth.

## issues

Daemon-owned backlog; requires the Kanban mod (`rove mod install kanban`, else `MOD_NOT_INSTALLED`). Statuses: `open`, `doing`, `hold`, `done` ([Work tracking](./WORK-TRACKING.md)).

- `issue-list --repo PATH [--status S1,S2] [--search Q]`: lists filtered issues plus `nextId` and `skipped`.
- `issue-create --repo PATH --title T [--body TEXT]`: creates an issue.
- `issue-update --repo PATH --id N [--title T] [--body TEXT] [--task ID|none] [--status S]`: edits fields, links/unlinks a session, or changes status.
- `issue-delete --repo PATH --id N`: deletes only the issue record (linked sessions and worktrees stay untouched).

## workitems

Read-only GitHub issues via `gh`; requires the Issues mod (`rove mod install issues`, else `MOD_NOT_INSTALLED`).

- `workitem-list --repo PATH [--state open|closed|all] [--limit N] [--search Q] [--assignee USER] [--author USER] [--label L]`: lists GitHub issues (`@me` supported).
- `workitem-start --repo PATH --number N [--vendor V] [--base-branch B]`: starts a session seeded with the issue title, body, and URL.

## routine

Scheduled and event-driven runs ([Routines](ROUTINES.md)). Enabled routines keep the daemon alive.

- `routine-list [--mode schedule|event|hybrid]`: lists routines, triggers, and next run times.
- `routine-create (--repo PATH | --no-repo) --name N (--prompt TEXT | --prompt-file PATH | --script CMD [--script-timeout SEC]) [--schedule CRON] [--event KIND[,KIND…]] [--event-branch GLOB] [--event-name NAME] [--event-action ACTION] [--vendor V] [--model M] [--effort LEVEL] [--base-branch B] [--precheck CMD] [--precheck-timeout SEC] [--precheck-fire-on pass|change|recover|break] [--grace MIN] [--persistent-session [--new-conversation]] [--scrub-env] [--env-allow VAR1,VAR2] [--disabled] [--target-task ID --target-tab TAB] [--notify] [--webhook]`: creates a routine (needs `--schedule`, `--event`, or `--webhook`). `--script` runs shell-only with no engine; `--persistent-session` reuses one standing session; `--scrub-env` strips sensitive host credentials (with exact exceptions via `--env-allow`); `--target-task`/`--target-tab` delivers into an existing tab.
- `routine-update --id ID [...]`: updates any routine field (`--enabled true|false` pauses/resumes; `--scrub-env true|false` toggles credential scrubbing; empty string `''` clears optional pins/precheck/schedule/event/env-allow/target).
- `routine-emit --event NAME [--kind ci_failed|pr_review_requested|issue_opened|webhook|local] [--repo PATH] [--id ID] [--action A] [--branch B] [--url URL] [--detail TEXT]`: triggers matching event-driven routines (`{ matched, fired }`).
- `routine-run-now --id ID`: triggers immediately, skipping precheck without shifting schedule.
- `routine-respond --run RUN_ID (--text T | --prompt-file PATH|-)`: stores a routine run response (`≤32,000` chars; prefer `report` for non-done outcomes or evidence).
- `routine-runs --id ID`: lists run history newest first with `deliveryId`, `deliveryStatus`, and `response`.
- `routine-delete --id ID`: deletes routine and history (existing sessions stay untouched).

## feedback

- `feedback --title T --body TEXT [--kind bug|idea|question]` *(offline)*: files a GitHub issue on Rove via `gh` (appends version/OS block; returns prefilled link if `gh` is unavailable).

## github

Per-machine GitHub authentication via `gh` (runs in the target machine's daemon):

- `github-status` *(group `read`)*: checks `git`, `gh`, signed-in `account`, `protocol`, `gitUsesGh`, `ssh`, and pending `login`.
- `github-login [--cancel]` *(group `edit`, class `credentials`)*: starts `gh auth login --web` device flow (`{ state, code, url }`) and syncs signed-out online machines on completion.
- `github-logout` *(group `edit`, class `credentials`)*: runs `gh auth logout` on this machine (affects all tools using `gh`).
- `github-sync --to ALIAS` *(group `edit`, class `credentials`)*: forwards this machine's `gh` token in memory to `ALIAS`.
- `github-apply --token TOKEN` *(internal, class `credentials`)*: receives forwarded token from `github-sync`; refused if called directly.
- `machine-update --to ALIAS` *(group `edit`)*: updates Rove on `ALIAS` to this machine's channel and restarts its daemon (`{ alias, from, to, changed }`).

## spaces

A [space](SPACES.md) is named `<mod>/<space>`. These verbs answer only on the computer the space is on.

- `space-create --title T [--id NAME] [--icon NAME] [--sample list|release-board] [--npm PACKAGE] [--github OWNER/REPO]`: writes and installs a working space. Never overwrites one.
- `space-list`: names, titles, versions, the `page` and `manifest` files to edit, and two addresses of each: `url` for a browser on this computer while `rove --web` runs, and `relayUrl` for a paired phone or another paired computer while the relay runs.
- `space-check --space S`: opens the newest page out of sight in an open web page and returns its errors. `clients: 0` means nothing was tried.
- `space-get --space S [--key K]`: the data, or one row. `warning` means strangers may have written it.
- `space-set --space S --key K (--value JSON | --remove) [--if-rev N]`: writes one row. A key is up to 128 letters, digits and `. _ : / -`, starting with a letter or digit. Keys under `ext/` hold outside data: an agent and the space's own process can write them, a page and your own terminal get `SPACE_FORBIDDEN`.
- `space-versions --space S`, `space-restore --space S --version N [--data]`: earlier pages, and going back to one.
- `space-share --space S --role view|operate`, `space-unshare --space S --role view|operate`: the link other people come in through.
