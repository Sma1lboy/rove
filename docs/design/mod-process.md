# Mod process

Status: v0 shipped. A mod can run one long-lived process, declared by
`[process]`, that draws native UI; the TUI and the web draw the same UI from
the same data. Author-facing contract: [../MOD-PROCESS.md](../MOD-PROCESS.md).

## Why

Before the process, a mod could put custom UI on screen only as a `[[panes]]`
terminal program. That already shows in both clients, because the web hosts
an xterm, but it is a terminal in a box: it cannot draw in the rail, take
web-native input, or look like the host. Every host-drawn mod surface
(`rove api prompt`, row tokens) had to be implemented twice, once per client.
Until this change `ui.prompt` existed only in the TUI.

Claude Code mods (2.1.287) show the shape that fixes this: a mod returns a
**declarative element tree**, and each client renders it with its own
primitives. Rove takes that idea, not its runtime. A Claude Code mod runs
inside the one process that draws it. Rove has a hub (the daemon) and several
clients (TUI, web, phones), so a mod's process runs once, beside the daemon, and
every client draws its last tree.

## Shape

```mermaid
flowchart LR
  M["mod process<br/>(any language; SDK runMod)"]
  H["daemon ModHost<br/>validate + cache"]
  T["TUI<br/>OpenTUI renderer"]
  B["rove-bridge"]
  W["web<br/>DOM renderer"]
  M -- "pane tree (JSON line)" --> H
  H -- "mod.ui channel" --> T
  H -- "mod.ui channel" --> B
  B -- "mods push" --> W
  T -- "mod.press RPC" --> H
  W -- "mod.press op" --> B
  B -- "mod.press RPC" --> H
  H -- "press (JSON line)" --> M
```

- **One process per mod, out of the daemon.** `[process] command = [...]` is
  spawned by the mod runtime, restarted with backoff when it dies, stopped on
  disable. A process that spins costs its own panes, not the daemon that every
  task depends on. The wire is JSON lines on stdio, so the "no required SDK"
  rule from [mods.md](./mods.md) still holds.
- **Events in, controls out.** A process subscribes to mod events over the
  same pipe and gets the `[[events]]` envelopes without a process per event;
  a press or a submitted field goes back as one line.
- **Push, not pull.** A process sends a new tree when its state changes. The
  daemon keeps the last valid tree per pane and publishes the full list on
  `mod.ui` (last-value, so a late client draws what is open now). Asking a
  remote process for a tree on every frame of every client would cost more
  than it buys.
- **One state, every client.** The process owns its state; clients hold only what
  is local to them (which button has focus). A press in the browser redraws
  the TUI.
- **A closed vocabulary, validated twice.** `box` / `text` / `button` / `input`, with
  spacing steps 0–3 and semantic tones, defined once in the SDK contract
  (`rove-mod-sdk/src/mod-tree.ts`). The daemon refuses a tree with an
  unknown element or prop (the last good tree stays and the refusal goes to
  the mod log). Each client validates again before drawing, as it does
  for row tokens. Every element must be drawable by every client; anything
  narrower needs a fallback before it joins.
- **Text is text.** The web sets process strings as DOM text, never markup.

## Where it draws

v0 has one site: the rail's **Mods** page, in the TUI and the web. Its rail
row appears only while some mod's process has a pane open, so nothing changes for users
without mod processes. Page keys: `↑`/`↓` (and `tab` in the TUI) move between controls,
`enter` presses a button or submits a field, `esc`/`q` leave, a click presses;
while a field has focus only movement and `esc` stay page keys. These are page-local
keys on the content pane, like the other rail pages' keys; they are recorded
as PROPOSED in [keybinding-decisions.md](./keybinding-decisions.md).

## Process and `[[pages]]`

`[[pages]]` (experimental) landed alongside: a mod's module loaded into the
TUI process that renders OpenTUI React with the full host API (theme, keymap,
dialogs, tasks). The two answer different questions and coexist:

| | `[[pages]]` | `[process]` |
|---|---|---|
| where it draws | TUI only | TUI and web (phones later), same tree |
| what runs | a module in the TUI process | its own process, beside the daemon |
| UI vocabulary | anything OpenTUI React can draw | `box`/`text`/`button`/`input` |
| state | per TUI | one per mod process, shared by every client |

The Mods page itself is registered in the same page registry (`mods` source,
`tui-react/pages/mods-pages.tsx`), so it sits on the rail like any page.
Whether pages should later render process trees in the web, or processes should grow a
page-sized surface of their own, is an open owner decision.

## Not yet

- Select, markdown/code and link elements.
- More render sites: a task-workspace tab, a footer segment, palette entries.
- Native renderers in the iOS/Android apps (the bridge already pushes `mods`).
- Restyling host-drawn sites. Rove mods stay at the orchestration layer;
  intercepting an engine's tool calls belongs to that engine's own extension
  system (for Claude Code, its mods), which already draws inside Rove's
  terminal tabs.
