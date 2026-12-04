# Precheck

```bash
--precheck "git log --since=24.hours --oneline | grep -q ."
```

Runs through your login shell in the workspace **before** starting an engine. Exit `0` proceeds; any non-zero exit or timeout (`--precheck-timeout`, default `120` s, clamped `1`–`600` s) skips the run (`skipped_precheck`) without creating a session. **Run now** skips the precheck.
