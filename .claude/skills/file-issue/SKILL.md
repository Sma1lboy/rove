---
name: file-issue
description: Turn a rough idea, a bug, or a batch of unsolved problems into well-structured GitHub issue(s) and file them with `gh`, auto-classifying type + labels from the content (recommend, then confirm) and following Rove's conventions (beginner-friendly framing, concrete file pointers, an acceptance checklist, zero AI/Anthropic attribution). Handles single, batch, and "file the unsolved problems" modes. Use when the user says "file an issue", "open a GitHub issue", "draft a good first issue", "batch these as issues", "上报 issue", "提个 issue", "报个 bug", "把没解决的发上去", or wants to hand low-priority tasks to outside contributors. Not for internal backlog, which is TODO.md (or `rove api issue-*` with the Kanban mod).
metadata:
  internal: true
---

# File a GitHub issue

GitHub Issues are for inbound user reports, not Rove's own backlog (AGENTS.md, `docs/WORK-TRACKING.md`). Backlog goes in `TODO.md`, or `rove api issue-create` when the Kanban mod is installed. File on GitHub only when the owner asks for a GitHub issue in that turn, typically to hand a task to outside contributors. If they just want something written down, use the backlog and say so.

The issue must be something a contributor can pick up cold: verified pointers, clear scope, explicit acceptance.

## Modes

- **Single**: one idea or bug, one issue. Show the draft and labels, then file.
- **Batch**: draft all, show a table (title + labels) for one confirmation, file in a loop, report URLs together.
- **Unsolved problems** ("把没解决的发上去"): turn each problem from this session into a `bug` or `enhancement` while the repro is fresh; say in the body it is filed, not fixed, with no implied owner. Then batch-confirm.

## Rules

- Filing publishes. Show drafts and labels before `gh issue create`. Editing a filed issue needs no re-confirmation.
- No AI / Anthropic / Claude / Codex attribution anywhere.
- Every file path, line, flag and function name is checked against the current tree. Re-check paths an Explore agent gave you; they can come back doubled or misspelled.
- "There is no X today" needs a `find`/`grep` that came back empty.
- English titles and bodies unless the user asks otherwise; talk to the user in their language.
- One concern per issue. "Add themes" is one issue per theme.
- Use only labels from `gh label list`. If one is missing, say so; don't substitute.

## Classify (propose, user confirms)

- `bug`: broken, throws, regression, a repro of wrong behaviour. Body leads with repro and expected vs actual.
- `enhancement`: add, support, would be nice.
- `documentation`: only docs change.
- `good first issue` (usually with `enhancement`): self-contained, low-risk, and a real mini-project touching 1–3 files, such as a greenfield feature, a new subcommand or a new theme. Not "add a unit test for X" or "extract a constant"; the owner has rejected those as not worth a newcomer's onboarding.
- `help wanted`: outside help wanted, not necessarily beginner-safe.

When unsure, give your best guess and the runner-up so the confirm is a yes/no.

## Body templates

`good first issue` / `enhancement` (drop sections that don't apply):

```markdown
## Background
<what exists, why it matters, what's missing; state greenfield absence if true>

## Why it's beginner-friendly      ← good first issue only
- <what knowledge is NOT needed>
- <why it is safely incremental>

## Scope
1. <step with the exact file to add/edit>
2. <next step, naming the registry/wiring point>
3. <docs update if user-facing>

## Important notes
- <constraints that would trip a newcomer>

## Acceptance
- <observable pass condition>
- <test / exit code / screenshot expectation>
```

`bug`:

```markdown
## Repro
1. <steps>

## Expected vs actual
- Expected: …
- Actual: …

## Environment / pointers
- <version, OS, file:line>
```

Terse, imperative scope steps; `file:line` pointers; repo-relative doc links.

## File and report

Pass the body through a quoted heredoc (`--body "$(cat <<'EOF' … EOF)"`) so Markdown survives. Report a table of number, title and URL. Offer follow-ups only with a concrete hook.
