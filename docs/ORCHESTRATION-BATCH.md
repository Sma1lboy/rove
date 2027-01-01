# Batch operations

Six verbs accept `--task-ids a,b,c` (and `--group`) concurrently in one call: `collect`, `update`, `interrupt`, `archive`, `unarchive`, and `delete`.

Run mixed verbs over one daemon call with `rove api batch`:

```bash
rove api batch --ops '[
  {"id":"status","verb":"list","params":{"status":"in_progress"}},
  {"id":"ports","verb":"ports","params":{"all":true}}
]'
```

| Flag | Values | Default | Purpose |
|---|---|---|---|
| `--ops` | JSON array or NDJSON | none | Up to 100 `{ verb, params?, argv?, id? }` ops |
| `--file` | Path or `-` | stdin | Read ops from file or stdin |
| `--concurrency` | `1`–`32` | `8` | Parallel ops cap |
| `--sequential` | flag | off | Run ops one by one in order |
| `--stop-on-error` | flag | off | Sequential; halt on first failure, skip rest |

Returns `{ ok, count, succeeded, failures, skipped?, results }` in input order. An item whose own result reports a failure (a `delete --wait` that failed, or `failures` above 0) has `ok: false` and keeps its `result`. Nested `batch` and CLI-only verbs (`watch`, `pane-graphics`, `workflow-*`) are refused.
