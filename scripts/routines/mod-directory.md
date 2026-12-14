The docs site's mod directory is generated from the public GitHub topic `rove-mod`; the rove.run/bots list from the seeds in `packages/rove-landing/bots/` plus the topic `rove-bot`.

1. Run `node scripts/scan-mods.mjs` from the repo root.
2. If it says the page is already current, make no commit and no PR — report that with the `rove api routine-respond` line the daemon prefixed to this prompt.
3. Otherwise it rewrote `docs/MOD-DIRECTORY.md`, `packages/rove-landing/mods.json` (the list rove.run/mods draws) and `packages/rove-landing/bots.json` (rove.run/bots): commit those files alone, push the branch, and open a PR titled `[routine] chore: refresh the mod directory`, naming in the body the repositories and bots added or removed, and every `skipped bot` line the scan printed with its reason. A PR that adds a bot is never merged by you: the owner reviews every bot before it is listed.

Never hand-edit these files — `scripts/scan-mods.mjs` owns them. Follow the repo's AGENTS.md for everything else (changesets, PR body length, no AI attribution).
