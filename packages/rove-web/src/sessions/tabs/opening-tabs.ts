import { createStore } from "../../store.ts"

export interface OpeningTab {
  readonly key: number
  readonly kind: string
  readonly leaf?: string
}

export const openingTabs = createStore<Readonly<Record<string, readonly OpeningTab[]>>>({})

let nextKey = 0

export const addOpeningTab = (taskId: string, kind: string, leaf?: string): number => {
  const key = ++nextKey
  const all = openingTabs.get()
  openingTabs.set({ ...all, [taskId]: [...(all[taskId] ?? []), { key, kind, ...(leaf ? { leaf } : {}) }] })
  return key
}

export const dropOpeningTab = (taskId: string, key: number): void => {
  const all = openingTabs.get()
  const list = all[taskId]
  if (!list) return
  const rest = list.filter((one) => one.key !== key)
  const { [taskId]: _, ...others } = all
  openingTabs.set(rest.length > 0 ? { ...others, [taskId]: rest } : others)
}
