import type { AppModel } from "./model.ts"
import { createStore, useStore } from "./store.ts"

type Draft = { draft: string; base: string; conflict: string | null }

function createSlot() {
  let current: Draft | null = null
  const busy = createStore(false)
  const listeners = new Set<(text: string) => void>()
  return {
    busy,
    read: () => current,
    keep(value: Draft) {
      current = value.draft === value.base && value.conflict === null ? null : value
    },
    discard() {
      current = null
    },
    saved(text: string) {
      current = null
      for (const update of listeners) update(text)
    },
    onSaved(update: (text: string) => void) {
      listeners.add(update)
      return () => {
        listeners.delete(update)
      }
    },
  }
}

const drafts = new WeakMap<AppModel, Map<string, ReturnType<typeof createSlot>>>()

export function fileDraft(model: AppModel, taskId: string, name: string) {
  let files = drafts.get(model)
  if (!files) {
    files = new Map()
    drafts.set(model, files)
  }
  const key = `${taskId}/${name}`
  let slot = files.get(key)
  if (!slot) {
    slot = createSlot()
    files.set(key, slot)
  }
  return slot
}

export function useFileDraft(model: AppModel, taskId: string, name: string) {
  const slot = fileDraft(model, taskId, name)
  return { slot, busy: useStore(slot.busy) }
}
