import { useState } from "react"
import { openDiff } from "../panels/panel-state.ts"
import type { Preview } from "../ui.ts"
import { readStoredMap } from "./diff-viewed.ts"

const KEY = "rove.diffBase"

export function loadBase(taskId: string): string | null {
  return readStoredMap(KEY)[taskId] ?? null
}

export function saveBase(taskId: string, ref: string | null): void {
  const all = readStoredMap(KEY)
  if (ref === null) delete all[taskId]
  else all[taskId] = ref
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {}
}

export function useDiffBase(view: Preview): [string | null, (ref: string | null) => void] {
  const [picked, setPicked] = useState(() => loadBase(view.taskId))
  const pick = (ref: string | null) => {
    saveBase(view.taskId, ref)
    setPicked(ref)
    if (ref !== null && view.scope !== "task") openDiff({ taskId: view.taskId, path: view.path, scope: "task" })
  }
  return [picked, pick]
}
