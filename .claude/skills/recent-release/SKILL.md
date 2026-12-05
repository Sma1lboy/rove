---
name: recent-release
description: Render Rove's recent releases as a self-contained, Rove-styled HTML page (Chinese by default). Reads shipped notes from packages/rove/CHANGELOG.md + git tags, filters to user-facing changes, and emits one standalone .html file in the `claude` theme (terracotta on near-black, JetBrains Mono, terminal chrome). Use when the user asks for a "release page", "发版速览", "recent release html", "把发版做成网页", or wants to share/post what changed.
metadata:
  internal: true
---

# Recent Release Page (Rove)

Renders shipped release notes as one self-contained HTML page in the product's look. It only reads: never edit `CHANGELOG.md` or changesets (drafting those is `changelog-generator`).

## Inputs

- **Range.** Default: the newest 3 stable releases in `packages/rove/CHANGELOG.md`. `next` and nightly builds are not in it, so a few days can hold no release. Honor a range the user names ("0.7.34 → 0.7.37", "最近 5 个版本", "今天的") exactly.
- **Language.** zh-CN unless the user asks for English.
- **Output.** `rove-release-notes-zh.html` at the repo root (`-en` for English) unless a path is given.

## How to build

1. **Gather.** Read the version sections in range. Get real dates from `git log --pretty="%h %ad %s" --date=short | grep -i "chore: release"`; "today" is the env's current date.
2. **Filter.** Keep what a user can see or feel; drop refactors, test-only, "no behavior change" and `Internal:` entries. Same bar as `changelog-generator`.
3. **Tag** each entry `FEAT` (new capability, including shipped tooling) or `FIX`.
4. **Translate** prose to natural Chinese. Keep identifiers, commands, chords, paths and version numbers verbatim; chords use `.kbd`, code uses `<code>`.
5. **Fill** a copy of `.claude/skills/recent-release/assets/template.html`; match the density and voice of `.claude/skills/recent-release/assets/example.html`. The newest version gets the `today` badge if it shipped today. Don't touch the `<style>` block; its colours come from `packages/rove-core/src/theme/claude.json`, so if that theme changes, re-derive from it rather than guessing.
6. **Write** one file, no external assets except the Google Fonts link. Tell the user to `! open <path>`. Don't commit unless asked.
