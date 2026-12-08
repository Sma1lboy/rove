# `packages/rove-web/src/` — Web UI reuse rules & chat building blocks

Style with Tailwind token classes in TSX and shared primitives/recipes in `src/ui/` (single stylesheet: `packages/rove-web/src/tailwind.css`). `scripts/web-ui-gate.mjs` enforces the mechanical rules on every PR.

## Reuse before adding

- Before adding any row, control, badge, disclosure, or icon, search `packages/rove-web/src/ui/` and sibling views first and reuse what already exists (add a variant there if none fits).
- Second use of the same visual pattern → extract it into `packages/rove-web/src/ui/` instead of copying class lists or eyeballing sizes/spacing.
- In the PR body (`## Evidence`), name the `src/ui/` primitive(s) you reused or extracted.

## Scale & icons

- **Font sizes** (`tailwind.css` clears Tailwind's default scale — `text-xs`/`text-sm`/`text-base`/`text-lg`/`text-xl` do not exist): use only `text-meta` (12px), `text-body` (13px), `text-title` (14px), `text-display` (16px).
- **Font families**: `font-sans` for prose, labels, controls; `font-mono` for transcript meta rows (tools, folds, notices, timestamps, code).
- **Icons** (`@tabler/icons-react`, sized via Tailwind classes — never numeric `size={N}` outside `src/ui/`):
  - Fold / directional chevrons & inline symbols: `<Chevron right={…} />` (`packages/rove-web/src/ui/chevron.tsx`, `size-2.5`, `stroke={3}`) or `<Mark is="fold|down|back|check|x|…" />` (`packages/rove-web/src/ui/glyph.tsx`, `size-[1em]`, `stroke={2.5}`). Never render raw `<IconChevron*>` outside `src/ui/` or squash `<Mark is="fold" />` with a narrower `w-*`.
  - Small inline / compact icons (`Button variant="icon"`, queue tags, meta labels): `size-3.5` (14px).
  - Standard toolbar / composer / panel icons (`chatTool()`, `ChatChip`, `SendOrStop`, `BOT_CONN_ICON`): `size-4` (16px).

## Chat & transcript building blocks

When adding or changing anything in the chat transcript or composer, pick from this list first:

| Need | Use | File |
| --- | --- | --- |
| Expandable summary row (`N tool calls`, notices, tool details, thinking, live notes) | `<ChatFoldRow>` (`ToolRow`, `NoticeRow`, `Thinking`) + `CHAT_TOOL_FULL`, `CHAT_FOLD_BODY` (`pl-5.5`) | `packages/rove-web/src/ui/transcript-row.tsx`, `packages/rove-web/src/ui/transcript.ts`, `packages/rove-web/src/transcript-parts.tsx` |
| Single tool / status / compacting line | `<ChatRow>` (`ToolRow`, `LiveStatus`, compacting), `CHAT_TOOL_NAME`, `CHAT_TOOL_TEXT`, `CHAT_TOOL_FAILED` | `packages/rove-web/src/ui/transcript-row.tsx`, `packages/rove-web/src/ui/transcript.ts`, `packages/rove-web/src/transcript-parts.tsx` |
| Inline running / ok / failed / fold indicator | `<ChatRowLeadMark lead="fold" \| "running" \| "ok" \| "failed" />`, shimmer `CHAT_TOOL_TEXT_RUNNING` / `LIVE_STATUS_TEXT`, waiting `<Dots />` | `packages/rove-web/src/ui/transcript-row.tsx`, `packages/rove-web/src/ui/transcript.ts`, `packages/rove-web/src/ui/dots.tsx` |
| Session / bot / worker status glyph | `<StatusGlyph status={…} />` (switches `StatusDots` / `StatusOrb`) | `packages/rove-web/src/ui/status-orb.tsx`, `packages/rove-web/src/ui/status-dots.tsx` |
| Status text tones | `TONE` (`text-success`, `text-warning`, `text-error`, `text-subtle`), `chatNoticeStatus` | `packages/rove-web/src/ui/tone.ts`, `packages/rove-web/src/ui/transcript.ts` |
| Turn-level spacing (messages, notices, compaction, interrupted) | `mt-4` (`chatTurnClass`, `chatNoticeClass`, `chatCompactionClass`, `CHAT_INTERRUPTED`) | `packages/rove-web/src/ui/transcript.ts` |
| Consecutive activity / in-turn row spacing (tools, folds, notices, thinking, unsent alert) | `CHAT_ROW_STEP` (`mt-0.5 first:mt-0`), `CHAT_ROW_AFTER_SAID` (`mt-1.5`), `CHAT_UNSENT`; body indent `CHAT_FOLD_BODY` (`pl-5.5`) | `packages/rove-web/src/ui/transcript.ts` |
| Buttons & composer controls | `Button`, `ChatBar`, `ChatChip`, `SendOrStop`, `ContextRing`, `PickerMenu`, `QueueRows`, `JumpToLatest`, `TermComposerBar` | `packages/rove-web/src/ui/button.tsx`, `packages/rove-web/src/ui/chat-composer.tsx`, `packages/rove-web/src/ui/term-composer.tsx` |

If an exception to `scripts/web-ui-gate.mjs` is genuinely unavoidable, mark the line with `ui-ok: <reason>`.
