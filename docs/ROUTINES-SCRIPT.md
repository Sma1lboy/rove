# Script routines

A script routine runs a shell command on a schedule or event without starting an engine, session, or worktree.

![A script routine runs a shell command without an engine, recording ran on exit 0 or script_failed with an Inbox alert otherwise](assets/automation/routines-script.svg)

```bash
rove api routine-create --repo . --name janitor --schedule "0 * * * *" \
  --script "./scripts/janitor.sh" --notify
```

Runs a shell command instead of an engine (no session or worktree). Exit `0` records `ran`. Exit `3`, what `send --if-runnable` and `should-run` exit with when they skip, records `skipped_blocked` and keeps the skip verdict they print (busy, awaiting-permission and so on). Anything else records `script_failed` and raises an Inbox alert. The last 4,000 characters of stdout become the run's response. Default timeout is `120` s (`--script-timeout`, max `600` s). `--precheck`, `--scrub-env`, and `--env-allow` still work; engine flags (`--vendor`, `--model`, `--effort`, `--base-branch`, `--persistent-session`, `--target-*`) are refused.
