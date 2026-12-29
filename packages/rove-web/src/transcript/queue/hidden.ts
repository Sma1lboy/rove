import { createStore } from "../../store.ts"

const NONE: ReadonlySet<string> = new Set()

export const hiddenQueued = createStore<ReadonlySet<string>>(NONE)
export const sendingNow = createStore<ReadonlySet<string>>(NONE)

const add = (change: (next: ReadonlySet<string>) => void, store: typeof hiddenQueued, id: string): void => {
  if (store.get().has(id)) return
  change(new Set([...store.get(), id]))
}

const remove = (change: (next: ReadonlySet<string>) => void, store: typeof hiddenQueued, id: string): void => {
  if (!store.get().has(id)) return
  const next = new Set(store.get())
  next.delete(id)
  change(next)
}

export const hideQueued = (id: string): void => add(hiddenQueued.set, hiddenQueued, id)
export const unhideQueued = (id: string): void => remove(hiddenQueued.set, hiddenQueued, id)
export const markSendingNow = (id: string): void => add(sendingNow.set, sendingNow, id)
export const clearSendingNow = (id: string): void => remove(sendingNow.set, sendingNow, id)

export const pruneSendingNow = (present: ReadonlySet<string>): void => {
  const now = sendingNow.get()
  const next = new Set([...now].filter((id) => present.has(id)))
  if (next.size !== now.size) sendingNow.set(next)
}
