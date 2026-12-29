import { groupBindings } from "./help-groups"
import { defaultKeymapCopy } from "./keybindings"

const WEB_ONLY: ReadonlySet<string> = new Set([
  "files.quickOpen",
  "files.searchText",
  "chat.effort.up",
  "chat.effort.down",
])

export function editableBindings(): ReturnType<typeof defaultKeymapCopy> {
  const editable = defaultKeymapCopy().filter((row) => row.keys.length > 0 || row.prefixKeys !== undefined)
  return groupBindings(editable).flatMap((group) => [...group.rows])
}

export const terminalBindings = (): ReturnType<typeof defaultKeymapCopy> =>
  editableBindings().filter((row) => !WEB_ONLY.has(row.id))
