import { useEffect } from "react"
import { userKeys } from "../keys/user-keys.ts"
import type { AppModel } from "../model.ts"
import { allCommands, keyInit } from "../shell/commands.ts"
import { useStore } from "../store.ts"
import { startNewTask } from "../ui.ts"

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
  useEffect(() => {
    const folders = window.roveDesktop?.folders
    if (!folders) return
    void folders.take().then((path) => path && startNewTask(path))
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files")
    const onOver = (e: DragEvent) => hasFiles(e) && e.preventDefault()
    const onDrop = (e: DragEvent) => {
      const items = [...(e.dataTransfer?.items ?? [])].filter((item) => item.kind === "file")
      const at = items.findIndex((item) => item.webkitGetAsEntry()?.isDirectory)
      const folder = e.dataTransfer?.files[at]
      if (!folder) return
      e.preventDefault()
      e.stopPropagation()
      startNewTask(folders.pathOf(folder))
    }
    window.addEventListener("dragover", onOver)
    window.addEventListener("drop", onDrop, { capture: true })
    const stop = folders.onOpen((path) => startNewTask(path))
    return () => {
      window.removeEventListener("dragover", onOver)
      window.removeEventListener("drop", onDrop, { capture: true })
      stop()
    }
  }, [])
}
