# Script routines

```bash
rove api routine-create --repo . --name janitor --schedule "0 * * * *" \
  --script "./scripts/janitor.sh" --notify
```

Runs a shell command instead of an engine (no session or worktree). Exit `0` records `ran`; anything else records `script_failed` and raises an Inbox alert. The last 4,000 characters of stdout become the run's response. Default timeout is `120` s (`--script-timeout`, max `600` s). `--precheck` still works; engine flags (`--vendor`, `--model`, `--effort`, `--persistent-session`, `--target-*`) are refused.
