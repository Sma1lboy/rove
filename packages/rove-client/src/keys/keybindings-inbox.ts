import type { RoveBinding } from "./keybindings-table.ts"

export const INBOX_BINDINGS: readonly RoveBinding[] = [
  {
    id: "inbox.show",
    scope: "global",
    keys: [],
    prefixKeys: ["i"],
    category: "Global",
    description: "Open Inbox",
  },
  {
    id: "inbox.nav",
    scope: "inbox",
    keys: ["j", "k", "down", "up"],
    category: "Inbox",
    description: "Move cursor up/down",
    hint: { keys: "j/k" },
  },
  {
    id: "inbox.open",
    scope: "inbox",
    keys: ["return"],
    category: "Inbox",
    description: "Open the selected Task and Terminal Tab",
    hint: { keys: "enter" },
  },
  {
    id: "inbox.later",
    scope: "inbox",
    keys: ["s"],
    category: "Inbox",
    description: "Move to Later or restore",
    hint: { keys: "s" },
  },
  {
    id: "inbox.delete",
    scope: "inbox",
    keys: ["d"],
    category: "Inbox",
    description: "Mark the selected item handled",
    hint: { keys: "d" },
  },
  {
    id: "inbox.deleteAll",
    scope: "inbox",
    keys: ["shift+d"],
    category: "Inbox",
    description: "Handle active items except gates",
    hint: { keys: "D" },
  },
]
