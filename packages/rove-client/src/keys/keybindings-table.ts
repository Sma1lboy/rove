import { CHAT_BINDINGS } from "./keybindings-chat.ts"
import { FILES_BINDINGS } from "./keybindings-files.ts"
import { INBOX_BINDINGS } from "./keybindings-inbox.ts"
import { SIDEBAR_BINDINGS } from "./keybindings-sidebar.ts"

export type RoveBindingScope = "global" | "sidebar" | "workspace" | "files" | "inbox" | "terminal"

export type RoveBindingHint = {
  keys: string
}

export type RoveBinding = {
  id: string
  scope: RoveBindingScope
  keys: readonly string[]
  prefixKeys?: readonly string[]
  category: string
  description: string
  hint?: RoveBindingHint
  presentation?: "onePress"
  bareKeys?: boolean
  yieldToPassthrough?: boolean
}

export const RoveKeymap: readonly RoveBinding[] = [
  {
    id: "palette.open",
    scope: "global",
    keys: [],
    prefixKeys: ["/"],
    category: "Global",
    description: "Search commands",
  },
  {
    id: "help.open",
    scope: "global",
    keys: ["f1"],
    category: "Global",
    description: "Show keybindings help",
    hint: { keys: "F1" },
    presentation: "onePress",
  },
  {
    id: "task.new",
    scope: "sidebar",
    keys: ["n"],
    category: "Sidebar",
    description: "New task",
    hint: { keys: "n" },
  },
  {
    id: "task.new.global",
    scope: "global",
    keys: [],
    prefixKeys: ["n", "t"],
    category: "Global",
    description: "New task",
  },
  {
    id: "task.openEditor",
    scope: "global",
    keys: [],
    prefixKeys: ["o"],
    category: "Global",
    description: "Open active Task directory in editor",
  },
  {
    id: "task.moveMode",
    scope: "global",
    keys: [],
    prefixKeys: ["m"],
    category: "Global",
    description: "Reorder sidebar rows (then j/k)",
  },
  {
    id: "settings.open",
    scope: "global",
    keys: [],
    prefixKeys: [","],
    category: "Global",
    description: "Open settings",
  },
  {
    id: "app.refresh",
    scope: "global",
    keys: [],
    prefixKeys: ["r"],
    category: "Global",
    description: "Refresh Rove onto the installed build (after an update)",
  },
  {
    id: "settings.open.sidebar",
    scope: "sidebar",
    keys: ["s"],
    category: "Sidebar",
    description: "Open settings",
    hint: { keys: "s" },
  },
  {
    id: "worktrees.open.sidebar",
    scope: "sidebar",
    keys: ["x"],
    category: "Sidebar",
    description: "Open worktrees",
    hint: { keys: "x" },
  },
  {
    id: "kanban.open",
    scope: "global",
    keys: [],
    prefixKeys: ["1"],
    category: "Global",
    description: "Open kanban (issues board)",
  },
  {
    id: "automations.open",
    scope: "global",
    keys: [],
    prefixKeys: ["2"],
    category: "Global",
    description: "Open routines (scheduled tasks)",
  },
  {
    id: "workItems.open",
    scope: "global",
    keys: [],
    prefixKeys: ["3"],
    category: "Global",
    description: "Open GitHub issues (external tracker)",
  },
  {
    id: "app.quit",
    scope: "sidebar",
    keys: ["q", "ctrl+q"],
    category: "Sidebar",
    description: "Quit (with confirm)",
    hint: { keys: "q" },
  },
  {
    id: "focus.sidebar",
    scope: "workspace",
    keys: ["ctrl+q"],
    prefixKeys: ["q"],
    category: "Workspace",
    description: "Back to sidebar (tasks)",
    hint: { keys: "ctrl+q" },
    presentation: "onePress",
  },

  {
    id: "focus.previous",
    scope: "global",
    keys: [],
    prefixKeys: ["h"],
    category: "Navigation",
    description: "Focus previous pane (files → workspace → sidebar)",
  },
  {
    id: "focus.next",
    scope: "global",
    keys: ["f4"],
    prefixKeys: ["l"],
    category: "Navigation",
    description: "Focus next pane (sidebar → workspace → files)",
    hint: { keys: "f4" },
    presentation: "onePress",
  },
  {
    id: "attention.next",
    scope: "global",
    keys: ["f7"],
    category: "Navigation",
    description: "Jump to the next available Inbox item",
    hint: { keys: "f7" },
    presentation: "onePress",
  },
  {
    id: "task.previous",
    scope: "global",
    keys: [],
    prefixKeys: ["tab"],
    category: "Navigation",
    description: "Back to the previous task",
  },
  {
    id: "workspace.filesToggle",
    scope: "global",
    keys: [],
    prefixKeys: ["z"],
    category: "Navigation",
    description: "Show or hide the Files pane",
  },
  {
    id: "view.redraw",
    scope: "global",
    keys: [],
    prefixKeys: ["r"],
    category: "Global",
    description: "Redraw the screen",
  },
  ...SIDEBAR_BINDINGS,

  ...CHAT_BINDINGS,

  ...FILES_BINDINGS,

  ...INBOX_BINDINGS,

  {
    id: "terminal.scroll-up",
    scope: "terminal",
    keys: ["ctrl+pageup"],
    category: "Terminal",
    description: "Scroll scrollback up",
    hint: { keys: "ctrl+pgup" },
  },
  {
    id: "terminal.scroll-down",
    scope: "terminal",
    keys: ["ctrl+pagedown"],
    category: "Terminal",
    description: "Scroll scrollback down",
  },
  {
    id: "terminal.reset",
    scope: "terminal",
    keys: ["f5"],
    category: "Terminal",
    description: "Reset terminal — kill the current shell and respawn",
    hint: { keys: "f5" },
    presentation: "onePress",
  },
] as const

const KEYMAP_BY_ID: ReadonlyMap<string, RoveBinding> = new Map(RoveKeymap.map((b) => [b.id, b]))

export function findBinding(id: string): RoveBinding | undefined {
  return KEYMAP_BY_ID.get(id)
}
