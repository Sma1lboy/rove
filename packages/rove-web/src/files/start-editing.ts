import { showEditor } from "../artifacts/file-view-state.ts"
import { type FileJump, jumpTo } from "../browser/file-jump.ts"
import { createStore } from "../store.ts"

export const editPlace = createStore<{ readonly key: string; readonly jump: FileJump } | null>(null)

function middleLine(host: HTMLElement | undefined): number | null {
  const box = host?.querySelector<HTMLElement>("[data-diff-scroll]")
  if (!box?.scrollTop) return null
  const { top, height } = box.getBoundingClientRect()
  const rows = [...box.querySelectorAll<HTMLElement>("[data-row]")]
  const row = rows.find((one) => one.getBoundingClientRect().bottom >= top + height / 2)
  return row ? Number(row.dataset.row) + 1 : null
}

export function startEditing(key: string): void {
  const views = [...document.querySelectorAll<HTMLElement>("[data-file-view]")]
  const line = middleLine(views.find((view) => view.dataset.fileView === key && view.clientHeight > 0))
  editPlace.set(line ? { key, jump: jumpTo(line) } : null)
  showEditor(key)
}
