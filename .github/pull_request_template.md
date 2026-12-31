<!--
≤150 words outside screenshots and code blocks. Delete what doesn't apply.
No AI/Anthropic/Claude/Codex attribution anywhere (AGENTS.md).
-->

## What changed

<!-- 1–3 sentences, from a Rove user's point of view. Not a file list. -->

## Evidence

<!-- One of:
  - Bug fix: the repro command, its failure before, the same probe passing after. Name the root cause.
  - Feature / refactor: the test that pins it, or how you know behaviour is unchanged.
  - Web UI: name the src/ui/ primitive(s) reused or extracted (see packages/rove-web/src/AGENTS.md).
  - Split file: the seam (this half owns X, that half owns Y).
  - Deduplication & placement: confirm new functions/methods do not overlap existing logic (consolidate into one source of truth and file in the right domain directory). -->

## UI evidence

<!-- Required when packages/rove/src/tui*/ or rove-harness/src/ changes.
     Harness only: /harness → xterm.js → PTY sidecar → real OpenTUI (docs/HARNESS.md).
     Get image links from `node scripts/pr-images.mjs`, or drag the images in here; do not commit them.
     If no frame can change (dropped import, moved type), replace this section
     with one line: `ui-evidence: none — <reason>`.
     New or moved keybinding? Mark it PROPOSED — placement is the owner's call. -->

| Before | After |
| --- | --- |
| ![Before](https://...) | ![After](https://...) |

Capture:
Viewport:
Fixture:
Theme:

<!-- Exemption lines, if any, go here:
file-size-exemption: <path> — <reason>   (only when this PR grows a file past ~500 lines) -->
