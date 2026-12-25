# Kanban, Routines and Issues pages

Pages replace the workspace pane while keeping the sidebar visible (`esc` or `q` closes). **Kanban** (`1`) and **Issues** (`3`) appear once installed via `rove mod install kanban` / `issues` or **Settings → Mods**.

## Kanban (`ctrl+a` `1`)

![The Kanban board: Backlog, In progress and Done for one workspace, with the card cursor on an in-progress story](assets/kanban.png)

Local [issue store](CONCEPTS.md#the-issue-store) per workspace (`tab` switches workspace) across four columns: **Backlog** (`open`), **In progress** (`doing` or linked to a session, with attention badges floated to the top), **Hold** (`hold`), and **Done** (`done`).

Press `n` to create a story, `d` to delete the story record (never deletes a linked session), or `enter` to open the detail drawer: edit title/description, change **STATUS** (`←`/`→`), inspect the last 12 engine events, or start a session linked to the card.

![The story detail drawer: editable title and description above the engine, workspace and after-start choices a session would launch with](assets/kanban-story.png)

![Filing a story from the board, then an agent moving its card into In progress](assets/kanban.gif)

<video controls playsInline preload="metadata" poster="assets/kanban.png" style={{ width: "100%" }}>
  <source src="assets/kanban.mp4" type="video/mp4" />
  Your browser cannot play this video. [Download the full-quality MP4](assets/kanban.mp4).
</video>

## Routines (`ctrl+a` `2`)

![The Routines page: three scheduled prompts with their repo, cron expression and next run, and the selected routine's prompt, precheck and run history below](assets/routines.png)

Manage scheduled and event-driven prompts (`n` create, `e` pause/resume, `s` run now, `d` delete, `enter` open latest run). See [Routines](ROUTINES.md).

## GitHub Issues (`ctrl+a` `3`)

Read-only GitHub issues via `gh` (`a` assigned to you, `tab` switch workspace, `r` refresh). Press `enter` to start a session with the issue body marked as untrusted input (or jump to its existing linked session). Nothing writes back to GitHub.

## Search

Press `ctrl+a` `/` to open the command palette: searches commands, session titles, and conversation text (2+ characters; excludes tool output). Words can come in any order, and exact phrases are listed first. Results from other machines join the list as they answer, within 3 seconds, and a machine that did not answer or runs too old a Rove is named under it. Earlier conversations and closed tabs are searched too and marked "earlier conversation"; `enter` on one opens its session, and rove-web opens the conversation itself.

## Mods

Enabled mods with open panes appear in the sidebar under their own name. Click to open (`↑`/`↓`/`tab` move, `enter` press or submit, `esc` leave). Actions sync live with the web client ([Mod process](MOD-PROCESS.md)).
