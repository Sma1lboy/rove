# Precheck

A precheck is a shell command that decides whether a scheduled run is worth starting. Use it to skip runs when nothing changed.

![A schedule fires, the precheck runs, and exit 0 starts a session while any other exit skips the run](assets/anim/precheck.svg)

```bash
--precheck "git log --since=24.hours --oneline | grep -q ."
```

Runs through your login shell in the workspace **before** starting an engine. Exit `0` proceeds; any non-zero exit or timeout (`--precheck-timeout`, default `120` s, clamped `1`–`600` s) skips the run (`skipped_precheck`) without creating a session. **Run now** skips the precheck. Internal Rove auth tokens and `webhook.secret` are always stripped from the precheck environment; add `--scrub-env` (and optional `--env-allow VAR1,VAR2`) to scrub host credential variables as well.
