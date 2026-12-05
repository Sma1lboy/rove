---
name: changelog-generator
description: Draft Rove release notes as Changesets. Writes user-facing entries as `.changeset/*.md` files for `@sma1lboy/rove` (consumed into `packages/rove/CHANGELOG.md` at release time). Use when the user asks for "changelog", "release notes", "what changed", "add a changeset", or before cutting a version. Picks which changes are user-facing and writes each as one changeset in Rove's voice.
metadata:
  internal: true
---

# Changelog Generator (Rove)

Writes one changeset per user-facing change. Format, client tags and the release flow: `docs/RELEASING.md`. `check-changeset.mjs` and `pre-pr` reject a malformed one.

Use it when the user asks for release notes or a changeset, or before a release to backfill user-facing changes that landed without one.

## Rules no gate checks

- Never hand-edit `packages/rove/CHANGELOG.md` or the `version` in `package.json`; `changeset version` writes both at release time.
- One changeset per coherent change. Three user-visible things are three changesets, or one with three bullets if they are one feature.
- Prefer `bun run changeset`; hand-write a new file under `.changeset/` only when scripting a batch.

## Voice

- Present tense, user's view: "Add X", "Fix Y", not "Added X" or "I added X".
- Lead with what changed. Add the why in a clause only when it is not obvious.
- Headlines take a short bold lead-in: `**The thing** — explanation`.
- Name commands, chords and paths in backticks rather than describing them.

## Filtering

Keep: features, behaviour a user can see or feel, user-visible bug fixes, packaging and install changes.

Skip: refactors, test additions, agent docs/skills/config, dependency bumps with no behaviour change, CI tweaks. Most commits are noise; never generate straight from `git log`. Test: would someone reading the GitHub releases page care? If not, skip it, or record "nothing to release" with `bun run changeset -- --empty`.

## How to draft

1. Find the cut point: the newest version heading in `packages/rove/CHANGELOG.md`, or the last `v*` tag.
2. `git log --no-merges <last-tag>..HEAD --pretty=format:'%h %s%n%b%n---'`, and read the pending files under `.changeset/` so you don't duplicate one.
3. Group the uncovered user-facing changes and write one changeset each.
4. Commit each changeset with the change it describes, and list the files in your report.

## Example body

```markdown
[tui][web] **Open terminals survive `rove pty-host handoff`** — they reconnect to the new host within about three seconds and replay only the missed output, instead of the TUI showing the session as dead or the web terminal freezing.
```
