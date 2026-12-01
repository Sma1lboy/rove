import { createStore } from "./store.ts"

export type HintPane = "sidebar"

const key = (pane: HintPane): string => `rove.web.hintUsed.${pane}`

export const hintsUsed = createStore<Readonly<Record<HintPane, boolean>>>({
  sidebar: localStorage.getItem(key("sidebar")) === "1",
})

export function markHintUsed(pane: HintPane): void {
  if (hintsUsed.get()[pane]) return
  localStorage.setItem(key(pane), "1")
  hintsUsed.set({ ...hintsUsed.get(), [pane]: true })
}
