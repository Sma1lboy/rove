import { showEditor } from "../artifacts/file-view-state.ts"
import { type FileJump, jumpTo } from "../browser/file-jump.ts"
import { createStore } from "../store.ts"

export const editPlace = createStore<{ readonly key: string; readonly jump: FileJump } | null>(null)

function readingLine(host: HTMLElement | undefined): number | null {
  const box = host?.querySelector<HTMLElement>("[data-diff-scroll]")
  if (!box) return null
  const { top, height } = box.getBoundingClientRect()
  const hit = box.querySelector("[data-jump]")
  const at = hit?.getBoundingClientRect()
  if (hit && at && at.bottom > top && at.top < top + height)
    return Number(hit.closest<HTMLElement>("[data-row]")?.dataset.row) + 1
  if (!box.scrollTop) return null
  const rows = [...box.querySelectorAll<HTMLElement>("[data-row]")]
  const row = rows.find((one) => one.getBoundingClientRect().bottom >= top + height / 2)
  return row ? Number(row.dataset.row) + 1 : null
}

export function startEditing(key: string): void {
  const views = [...document.querySelectorAll<HTMLElement>("[data-file-view]")]
  const line = readingLine(views.find((view) => view.dataset.fileView === key && view.clientHeight > 0))
  editPlace.set(line ? { key, jump: jumpTo({ line }) } : null)
  showEditor(key)
}
