import { createStore } from "../../store.ts"
import { type ToastTone, dismissToastsAbout, dismissWaiting, swapToast, toast } from "../../ui.ts"

export const pressing = createStore<Readonly<Record<string, string>>>({})
const running = new Set<string>()
const SHOW_MS = 300

const rowShown = (taskId: string): boolean => {
  if (typeof document === "undefined") return false
  const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(taskId) : taskId
  const row = document.querySelector(`[data-pressing="${escaped}"]`)
  const box = row?.getBoundingClientRect()
  return !!box && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight
}

export async function once<T>(
  key: string,
  label: string,
  run: () => Promise<T>,
  on: { readonly taskId?: string; readonly silent?: true } = {},
): Promise<T | undefined> {
  if (running.has(key)) return
  running.add(key)
  dismissToastsAbout(key)
  const { taskId, silent } = on
  if (taskId) pressing.set({ ...pressing.get(), [taskId]: label })
  const late = silent
    ? undefined
    : setTimeout(() => {
        if (taskId && rowShown(taskId)) return
        toast(label, "info", undefined, 600_000, key)
      }, SHOW_MS)
  try {
    return await run()
  } finally {
    clearTimeout(late)
    running.delete(key)
    if (taskId) {
      const { [taskId]: _, ...rest } = pressing.get()
      pressing.set(rest)
    }
    setTimeout(() => dismissWaiting(key, label), 0)
  }
}

export const say = (key: string, text: string, tone: ToastTone = "info"): void => swapToast(key, text, tone)
