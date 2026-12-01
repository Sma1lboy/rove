import { groupBindings } from "./help-groups"
import { defaultKeymapCopy } from "./keybindings"

export function editableBindings(): ReturnType<typeof defaultKeymapCopy> {
  const editable = defaultKeymapCopy().filter((row) => row.keys.length > 0 || row.prefixKeys !== undefined)
  return groupBindings(editable).flatMap((group) => [...group.rows])
}
