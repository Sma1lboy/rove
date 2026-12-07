The docs site's mod directory is generated from the public GitHub topic `rove-mod`.

1. Run `node scripts/scan-mods.mjs` from the repo root.
2. If it says the page is already current, make no commit and no PR — report that with the `rove api routine-respond` line the daemon prefixed to this prompt.
3. Otherwise it rewrote `docs/MOD-DIRECTORY.md` and `packages/rove-landing/mods.json` (the list rove.run/mods draws): commit those two files alone, push the branch, and open a PR titled `[routine] chore: refresh the mod directory`, naming in the body the repositories added or removed.

Never hand-edit either file — `scripts/scan-mods.mjs` owns them. Follow the repo's AGENTS.md for everything else (changesets, PR body length, no AI attribution).
