---
"@sma1lboy/rove": patch
---

[cli] Add a worktree-local, green-only input-hash cache (`.scratch/pre-pr-cache/`) to `scripts/pre-pr.mjs` keyed on source/transitive-dependency trees, tool versions (`bun`/`tsc`/`biome`), `origin/main` SHA + merge-base, env vars, `.env*` files, `bun.lock`, and check scripts, with `--no-cache` to force a full run.
