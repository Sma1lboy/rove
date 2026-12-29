# 0038: On a computer, rove-web lays a session out in blocks

Status: accepted (2026-12-29)

## Context

The right side of a session in rove-web was three separate things, each with its own way to open and close: a Chat / Terminal toggle in the tab strip, a side panel with column tabs and launcher buttons for Files, Diff, Context, the bot panel and the Browser, and a "Chat as a side column" setting that put the chat next to the terminal. The owner asked for one model: everything is a tab in a block, and any block can be split up, down, left or right. The sample he approved is at https://personal.sma1lboy.me/s/rove-blocks .

## Decision

1. On a computer a session is a tree of blocks (`packages/rove-web/src/blocks/`). A leaf has tabs; a split is a row or a column with weights. A tab id is `chat:<tabId>`, `term:<tabId>`, `page:<browserTabId>`, or a view kind (`files`, `diff`, `quota`, `bot`).
2. Two stores, both in the browser. `rove.web.panels` (`panels/panel-state.ts`) says which views and pages are open, and is all a phone reads. `rove.web.blocks` (`blocks/block-state.ts`) says in which block each tab sits. Code opens and closes through `panel-state`; `reconcile` (`block-model.ts`) places what is new and removes what is gone. Nothing edits the tree to open a view.
3. Where a new tab goes. Session tabs go to the block with the chat. Views and pages go to the right. A page and a list view (Files, Diff, Context) get a block each, so opening a file leaves the file list in sight; three columns start at 40% / 20% / 40%. From the block with the chat, **+** opens on the right; from any other block it opens in that block.
4. What an agent opens (`rove api panel-show`, a Desktop browser page, a file link) never takes the keyboard. A tab behind another one is brought to the front with `revealTab`. A view or page the person closed stays closed and puts a dot on **+**, the rule the side panel had.
5. The first load after this change carries the old layout over: the side panel's columns become blocks in the same order, with the panel's width, and a session with "Chat as a side column" gets the chat beside the terminal (`block-legacy.ts`). The setting and the Chat / Terminal toggle are deleted; there is no switch back.
6. When a row cannot give each block 320px (150px in a column), its last two blocks fold into one that has the tabs of both, until the row fits. The stored tree is not changed, so widening the window brings it back. Under the phone width there are no blocks.
7. The current session and up to four others that have a web page stay mounted, so a page keeps its state while you look at another session.
8. `ctrl+[` / `ctrl+]`, `ctrl+1`–`9` and `ctrl+a` `w` act on the block that has the keyboard. The keys did not move; the change of scope is logged as PROPOSED in `docs/design/keybinding-decisions.md`.
9. Dividing one terminal into panes (`rove api pane-open`, `cmd+d`) is not folded into blocks. That layout lives in the daemon and the TUI draws it too; a block tree is one browser's. Its menu items read "Split terminal right / down" so they do not share a label with a block's "Split right / down".
10. Theme packages: `session.header` is drawn only when a package fills it, `session.body` wraps the blocks, `panel.frame` is a tab that cannot be closed, `panel.tabs` is phone only, and `layout.panelWidth` sizes the package's block.

## Consequences

The layout is per browser. Another computer, or the phone, does not see it, and the daemon still only hears whether a side view is open (`panelOpen`).

A package that draws `session.body` loses the kept-alive pages of other sessions, because its frame holds one session.

Not built yet: an unread dot on a tab behind another, keyboard commands that move or split a block, and dragging a divider while a row is folded. If panes should become block tabs, the daemon has to say which pane is which tab first.
