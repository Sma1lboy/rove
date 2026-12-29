import type { TaskRow } from "rove-bridge/protocol"
import { everyRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { createStore } from "../store.ts"

export const railCursorTask = createStore<string | null>(null)

export function aimedTask(model: AppModel): TaskRow | null {
  const inRail = document.activeElement?.closest(".rail") != null
  const id = (inRail ? railCursorTask.get() : null) ?? model.selection.get().taskId
  return everyRow(model).find((task) => task.id === id) ?? null
}

export function holdRail(from: Element | null): void {
  from?.closest<HTMLElement>('[data-tp-region="rail"]')?.focus({ preventScroll: true })
}

export function cursorAfter(
  rows: readonly { readonly id: string }[],
  lastAt: number,
  selectedId: string | null,
): string | null {
  if (lastAt >= 0 && rows.length > 0) return rows[Math.min(lastAt, rows.length - 1)]?.id ?? null
  return selectedId && rows.some((row) => row.id === selectedId) ? selectedId : (rows[0]?.id ?? null)
}
