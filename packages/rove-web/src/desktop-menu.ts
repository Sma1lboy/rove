import { useEffect } from "react"
import { allCommands, keyInit } from "./commands.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { userKeys } from "./user-keys.ts"

export function menuKeys(): Record<string, string> {
  const direct = allCommands().filter((command) => !command.prefix && command.chords[0])
  return Object.fromEntries(direct.reverse().map((command) => [command.id, command.chords[0] ?? ""]))
}

export function runFromMenu(model: AppModel, id: string): void {
  const all = allCommands().filter((command) => command.id === id)
  const direct = all.find((command) => !command.prefix)
  const chord = direct?.chords[0]
  if (chord && !window.dispatchEvent(new KeyboardEvent("keydown", keyInit(chord)))) return
  if (direct?.surface) return
  all.find((command) => !command.surface && command.live?.(model) !== false)?.run(model)
}

export function useDesktopMenu(model: AppModel): void {
  const keys = useStore(userKeys)
  useEffect(() => {
    void keys
    window.roveDesktop?.menu?.setKeys(menuKeys())
  }, [keys])
  useEffect(() => window.roveDesktop?.menu?.onCommand((id) => runFromMenu(model, id)), [model])
}
