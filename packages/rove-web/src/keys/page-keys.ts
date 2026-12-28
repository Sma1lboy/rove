import type { AppModel } from "../model.ts"
import { allCommands } from "../shell/commands.ts"
import { focusActiveWorkspace } from "../shell/pane-focus.ts"
import type { PageKeys } from "../spaces/space-frame.tsx"

const FROM_A_PAGE: ReadonlySet<string> = new Set([
  "palette.open",
  "help.open",
  "focus.next",
  "attention.next",
  "chat.tab.cycle-next",
  "chat.tab.cycle-prev",
  "chat.tab.goto",
])

const commands = () => allCommands().filter((command) => !command.prefix && FROM_A_PAGE.has(command.id))

export const pageKeys = (model: AppModel): PageKeys => ({
  chords: () => commands().flatMap((command) => command.chords),
  press(chord) {
    const command = commands().find((one) => one.chords.includes(chord) && one.live?.(model) !== false)
    if (command?.id === "focus.next") focusActiveWorkspace()
    else command?.run(model, chord)
  },
})
