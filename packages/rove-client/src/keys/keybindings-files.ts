/**
 * `scope: "files"` rows, spread into `keybindings-table.ts`, which owns the
 * contract (stable `id`, spread order = display order, `hint` vs `keys`).
 */

import type { RoveBinding } from "./keybindings-table.ts"

export const FILES_BINDINGS: readonly RoveBinding[] = [
  {
    // POSITIONAL: alternating [down, up] pairs (slot dispatch).
    id: "files.nav",
    scope: "files",
    keys: ["j", "k", "down", "up"],
    category: "Files",
    description: "Move cursor up/down",
    hint: { keys: "j/k" },
  },
  {
    // l → expand / descend into first child / open file; h → collapse / jump
    // to parent. Plain letters are fine: files-scoped (docs/KEYBINDINGS.md).
    // POSITIONAL: alternating [collapse, expand] pairs (slot dispatch).
    id: "files.hierarchy",
    scope: "files",
    keys: ["h", "l", "left", "right"],
    category: "Files",
    description: "Collapse / expand tree level",
    hint: { keys: "h/l" },
  },
  {
    // Opens the configured TTY editor (nvim/vim: side-by-side diff vs HEAD when
    // changed). Resolution failure falls back to the read-only preview.
    id: "files.open",
    scope: "files",
    keys: ["return"],
    category: "Files",
    description: "Open file in configured editor (diff when supported)",
    hint: { keys: "enter" },
  },
  {
    // Brackets mean "adjacent tab" everywhere (cf. ctrl+[ / ctrl+]).
    // POSITIONAL: [previous tab, next tab] pairs (slot dispatch).
    id: "files.tab",
    scope: "files",
    keys: ["[", "]"],
    category: "Files",
    description: "Switch tab (cycle All / Changes)",
    hint: { keys: "[/]" },
  },
  {
    id: "files.refresh",
    scope: "files",
    keys: ["r"],
    category: "Files",
    description: "Refresh",
    hint: { keys: "r" },
  },
  {
    // Changes tab scope: working tree (uncommitted) ⇄ Branch (vs base).
    id: "files.scope",
    scope: "files",
    keys: ["b"],
    category: "Files",
    description: "Toggle Changes scope (working ↔ branch vs base)",
    hint: { keys: "b" },
  },
  {
    // Read-only diff in a workspace content tab, without stealing focus
    // (enter opens the editable editor instead).
    id: "files.diff",
    scope: "files",
    keys: ["d"],
    category: "Files",
    description: "Open read-only diff in a workspace tab",
    hint: { keys: "d" },
  },
  {
    // PROPOSED, awaiting owner sign-off (docs/design/keybinding-decisions.md).
    // The whole worktree's diff in one tab. Shadows nothing here, and the
    // header chip does the same job chord-free. `shift+d`, not `"D"`: matchKey
    // mints `shift+d`, so a bare uppercase key never matches.
    id: "files.diffAll",
    scope: "files",
    keys: ["shift+d"],
    category: "Files",
    description: "Open the whole worktree's diff in one workspace tab",
    hint: { keys: "D" },
  },
  {
    id: "files.openExternal",
    scope: "files",
    keys: ["o"],
    category: "Files",
    description: "Open file in system default app (audio / video / pdf preview)",
    hint: { keys: "o" },
  },
  {
    // Pastes `@<path>` into the engine composer WITHOUT submitting, so the
    // user keeps typing around it.
    id: "files.mention",
    scope: "files",
    keys: ["a"],
    category: "Files",
    description: "Inject @<path> mention into the engine pane",
    hint: { keys: "a" },
  },
  {
    // PROPOSED, awaiting owner sign-off (docs/design/keybinding-decisions.md).
    // One query over file names and file text. While active the bare-letter
    // files chords de-register so they type into the query (same as sidebar `/`).
    id: "files.search.enter",
    scope: "files",
    keys: ["/"],
    category: "Files",
    description: "Search file names and text",
    hint: { keys: "/" },
  },
  {
    // PROPOSED, awaiting owner sign-off (docs/design/keybinding-decisions.md).
    // All tab only: `.` names what it hides. Free in the Files scope.
    id: "files.hidden",
    scope: "files",
    keys: ["."],
    category: "Files",
    description: "Show or hide dot files and folders on the All tab",
    hint: { keys: "." },
  },
  {
    // PROPOSED, awaiting owner sign-off (docs/design/keybinding-decisions.md).
    // Changes tab only: flat list ⇄ folder tree; the header chip does the same chord-free.
    id: "files.changesView",
    scope: "files",
    keys: ["t"],
    category: "Files",
    description: "Show Changes as a folder tree or a flat list",
    hint: { keys: "t" },
  },
  {
    // Only while searching; j/k reach the query. POSITIONAL: [down, up] pairs.
    id: "files.search.nav",
    scope: "files",
    keys: ["down", "up"],
    category: "Files",
    description: "Move highlight in file search results",
  },
  {
    id: "files.search.submit",
    scope: "files",
    keys: ["return"],
    category: "Files",
    description: "Open the highlighted search result",
  },
  {
    id: "files.search.cancel",
    scope: "files",
    keys: ["escape"],
    category: "Files",
    description: "Close file search",
  },
  {
    // Sends the PR prompt into the engine pane. Prefix-only: a files-scoped
    // ctrl+p is unreachable from the sidebar (project filter) and the terminal
    // (passthrough). shift+p because "PR" reads uppercase. Registered by the
    // workspace host (host-keybindings.ts), so it fires from any pane.
    id: "files.createPR",
    scope: "global",
    keys: [],
    prefixKeys: ["p", "shift+p"],
    category: "Files",
    description: "Ask the agent to create a PR from the current task",
  },
  {
    // PROPOSED, awaiting owner sign-off (docs/design/keybinding-decisions.md).
    // Keyboard mirror of the row menu's "Fix failing checks". `k` is free
    // behind the prefix and sits beside `p`/`P`: same shape of action.
    id: "files.fixChecks",
    scope: "global",
    keys: [],
    prefixKeys: ["k"],
    category: "Files",
    description: "Ask the agent to fix the failing PR checks",
  },
  {
    // PROPOSED, awaiting owner sign-off (docs/design/keybinding-decisions.md).
    // Keyboard mirror of the row menu's "Sync with base"; `u` = "update from base".
    id: "files.syncBase",
    scope: "global",
    keys: [],
    prefixKeys: ["u"],
    category: "Files",
    description: "Merge the base branch into this task's worktree",
  },
  // ─── Diff review (read-only diff content tab) ─────────────────────────
  // Registered by preview-review.tsx, live only in the focused diff tab, where
  // nothing is typed: bare letters are safe there despite the workspace scope.
  {
    id: "diff.review.cursor",
    scope: "workspace",
    keys: ["j", "k", "down", "up"],
    bareKeys: true,
    category: "Diff review",
    description: "Move the line cursor over the diff",
    hint: { keys: "j/k" },
  },
  {
    id: "diff.review.range",
    scope: "workspace",
    keys: ["v"],
    bareKeys: true,
    category: "Diff review",
    description: "Toggle range anchor at the cursor",
    hint: { keys: "v" },
  },
  {
    id: "diff.review.note",
    scope: "workspace",
    keys: ["c"],
    bareKeys: true,
    category: "Diff review",
    description: "Add a review note at the cursor",
    hint: { keys: "c" },
  },
  {
    id: "diff.review.send",
    scope: "workspace",
    keys: ["s"],
    bareKeys: true,
    category: "Diff review",
    description: "Send all unsent review notes to the engine",
    hint: { keys: "s" },
  },
  {
    id: "diff.review.drop",
    scope: "workspace",
    keys: ["x"],
    bareKeys: true,
    category: "Diff review",
    description: "Drop the review note the cursor sits inside",
    hint: { keys: "x" },
  },
  {
    // Registered by the preview itself, so it's live on image/binary previews
    // too, hence "file", not "diff".
    id: "diff.review.reload",
    scope: "workspace",
    keys: ["r"],
    bareKeys: true,
    category: "Diff review",
    description: "Reload the previewed file from disk",
    hint: { keys: "r" },
  },
]
