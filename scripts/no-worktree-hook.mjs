#!/usr/bin/env node

import { spawnSync } from "node:child_process"

const BANNED = [".rove/init.sh", ".rove/init-prompt.md", ".rove/teardown.sh"]

const tracked = spawnSync("git", ["ls-files", "--", ...BANNED], { encoding: "utf8" }).stdout.split("\n").filter(Boolean)
if (tracked.length > 0) {
  console.error(`no-worktree-hook: this repo must not ship ${tracked.join(", ")}.

Rove supports per-worktree hooks for other people's repos; the Rove repo itself does not use them.
Each time one landed here (#2830 and earlier) it ran an install in every new worktree,
dirtied bun.lock, and slowed every session start. See AGENTS.md "Owner's calls".

Instead: delete the file. A fresh worktree runs \`bun run setup\` by hand when it needs to build or test.
If a new worktree is missing something, fix it in scripts/ensure-opentui-submodule.mjs or \`bun run setup\`, not in a hook.`)
  process.exit(1)
}
