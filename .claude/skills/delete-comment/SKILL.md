---
name: delete-comment
description: Empty one package or directory of code comments and add it to the comment-free list. Every comment is read and sorted (restatement, stale, excuse, decision record); decisions move to docs/adr, known defects to TODO.md, the rest is deleted, and scripts/comment-gate.mjs then keeps the path empty. Use when the owner says "delete-comment", "清注释", "注释清理", "把 X 的注释删掉", or names a path to make comment-free.
---

# delete-comment

The rule and why: `docs/adr/0004-comment-free-paths.md`. Commands: `node scripts/comment-gate.mjs --help`.

Every path under `packages/` and `scripts/` is already comment-free except `packages/rove-plugin-sdk`. Do not empty it until its doc comments are in `docs/PLUGIN-SDK.md`: outside plugin authors read them in their editor. Once they are, empty it in one PR and drop its exclusion from `CLEAN` in the gate.

## Sort every comment

Read the whole `--list` output. Do not sample, and do not sort with a regex: a decision record and a restatement look the same until you read the code line under them.

| Kind | Looks like | What happens |
| --- | --- | --- |
| Restatement | `/** Delete an automation. */` over `deleteAutomationOp` | deleted |
| Stale | names a file, version or framework that is gone | deleted; `git grep` the name first |
| Excuse | `KNOWN BUG`, `TODO`, `hack`, `for now`, `workaround` | deleted; the defect goes into `TODO.md` with file and symptom |
| Decision record | why this and not the obvious other thing; what breaks if you change it | moved to the docs |

"Must stay in sync with X" is stale when X is gone and a decision when X exists.

## Where decisions go

Write them down before deleting anything. A decision already recorded is not written twice.

- Chord placement: `docs/design/keybinding-decisions.md`.
- A topic with a page under `docs/design/`: that page.
- Everything else: a new ADR under `docs/adr/`, one per topic. Numbered rules, each one sentence of rule and one of what breaks without it, naming the function.
- Check every function, file and binding id you name in the ADR against the code.

## Do not

- Delete comments in a path you are not finishing; nothing stops them coming back.
- Replace a deleted comment with a longer name that restates it (`deleteAutomationAndItsHistoryOp`).
- Add a per-line escape marker to the gate. A reason worth keeping is worth an ADR line.
- Run `biome format --write` outside the stripped path.
