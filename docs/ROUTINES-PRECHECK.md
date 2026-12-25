# Precheck

A precheck is a shell command that decides whether a scheduled run is worth starting. Use it to skip runs when nothing changed.

![A schedule fires, the precheck runs, and exit 0 starts a session while any other exit skips the run](assets/anim/precheck.svg)

```bash
--precheck "git log --since=24.hours --oneline | grep -q ."
```

Runs through your login shell in the workspace **before** starting an engine (with `--no-repo`, in `<home>/.rove/routines/<id>/`; for a routine a [bot package](BOTS-PACKAGES.md) brings, in the bot's home). `$ROVE_ROUTINE_DIR` names that folder, for prechecks and `--script` commands alike. Exit `0` proceeds; any non-zero exit or timeout (`--precheck-timeout`, default `120` s, clamped `1`–`600` s) skips the run (`skipped_precheck`) without creating a session. **Run now** skips the precheck. Internal Rove auth tokens and `webhook.secret` are always stripped from the precheck environment; add `--scrub-env` (and optional `--env-allow VAR1,VAR2`) to scrub host credential variables as well.

## Fire on a change

By default the precheck has no memory: exit `0` runs, anything else skips. `--precheck-fire-on` makes it compare this check with the last one the routine counted (a skip or a delivered run, not one whose dispatch failed, so a lost run is retried on the next tick):

| `--precheck-fire-on` | Runs when |
| --- | --- |
| `pass` (default) | the precheck exits `0`, same as before |
| `change` | pass/fail flipped or stdout (trimmed) differs; the first check counts as a change |
| `recover` | it failed last time and passes now |
| `break` | it passed last time (or never ran) and fails now; a timeout counts as failing |

```bash
# Service Watch: one session when the site goes down, one when it comes back
rove api routine-create --no-repo --name "site down" --schedule '*/5 * * * *' --prompt "Find out why it is down" \
  --precheck "curl -fsS https://example.com/health" --precheck-fire-on break
# Issue Triage: run only when the open-issue list changed
rove api routine-create --repo . --name triage --schedule '0 * * * *' --prompt "Triage the new issues" \
  --precheck "gh issue list --state open --json number --jq '.[].number'" --precheck-fire-on change
```

Every precheck, in every mode, gets the last counted result as `ROVE_PRECHECK_PREV_STATE` (`pass`, `fail`, or empty on the first check), `ROVE_PRECHECK_PREV_EXIT`, `ROVE_PRECHECK_PREV_STDOUT` and `ROVE_PRECHECK_PREV_AT`, so a `pass`-mode precheck can do its own comparison. A `--script` routine gets the same variables. Outside `pass`, the session prompt also says which way it flipped and carries the before and after stdout. `--precheck-fire-on` is set together with `--precheck`; passing the command again without it goes back to `pass`.
