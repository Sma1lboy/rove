import type { KeyboardEvent } from "react"

const PAGE = 10
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()
const rows = (root: HTMLElement, col: string) => [
  ...root.querySelectorAll<HTMLElement>(`[data-col="${col}"]:not(:disabled)`),
]
const label = (el: HTMLElement) => fold(el.getAttribute("aria-label") ?? el.textContent ?? "")
const checkedIn = (list: readonly HTMLElement[]) =>
  list.find((b) => b.getAttribute("aria-checked") === "true") ?? list[0]

export interface PickerKeys {
  readonly narrow: boolean
  readonly columns: readonly string[]
  readonly find?: HTMLElement | null
  readonly onFindEnter: () => void
}

export function pickerKey(e: KeyboardEvent, root: HTMLElement, o: PickerKeys) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return
  const at = document.activeElement as HTMLElement | null
  if (!at) return
  const go = (el: HTMLElement | undefined) => {
    e.preventDefault()
    el?.focus()
  }
  if (o.find && at === o.find) {
    const models = rows(root, "model")
    if (e.key === "ArrowDown") go(models[0])
    else if (e.key === "ArrowUp") go(models.at(-1))
    else if (e.key === "Enter") {
      e.preventDefault()
      o.onFindEnter()
    }
    return
  }
  const col = at.dataset.col
  if (!col) return
  if (/^[1-9]$/.test(e.key)) {
    const row = rows(root, "model")[Number(e.key) - 1]
    if (!row) return
    go(row)
    row.click()
    return
  }
  const key = e.key === "h" ? "ArrowLeft" : e.key === "l" ? "ArrowRight" : e.key
  const horizontal = o.narrow && col !== "model"
  const [back, ahead] = horizontal ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"]
  const across = o.narrow ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"]
  const list = rows(root, col)
  const i = list.indexOf(at)
  const n = list.length
  if (key === back && i === 0 && col === "model" && o.find) return go(o.find)
  if (key === back || key === ahead) return go(list[(i + (key === ahead ? 1 : -1) + n) % n])
  if (key === "Home" || key === "End") return go(key === "Home" ? list[0] : list.at(-1))
  if (key === "PageUp" || key === "PageDown")
    return go(list[Math.max(0, Math.min(n - 1, i + (key === "PageDown" ? PAGE : -PAGE)))])
  if (across.includes(key)) {
    const next = o.columns[o.columns.indexOf(col) + (key === across[1] ? 1 : -1)]
    if (next) go(checkedIn(rows(root, next)))
    return
  }
  if (e.key.length !== 1 || e.key === " ") return
  const ch = fold(e.key)
  const hit = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((el) => label(el).startsWith(ch))
  if (hit) go(hit)
}
