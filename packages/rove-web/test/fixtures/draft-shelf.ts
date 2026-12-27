import type { DraftShelf, ShelfDraft, ShelfMark } from "../../src/editor/drafts/draft-shelf.ts"
import { longDrafts } from "../../src/editor/drafts/long-drafts.ts"
import { windowDrafts } from "../../src/editor/drafts/window-drafts.ts"
import type { DraftStorage } from "../../src/editor/text-drafts.ts"
import { storage } from "./draft-storage.ts"

export function memoryShelf() {
  const drafts = new Map<string, Map<number, ShelfDraft>>()
  const marks = new Map<string, ShelfMark>()
  const is = { full: false, dead: false, silent: false, unstoppable: false }
  const unreadable = new Set<number>()
  let release = () => {}
  let lost = () => {}
  let gate = Promise.resolve()
  const answer = async () => {
    if (is.silent) await new Promise(() => {})
    if (is.dead) throw new Error("no database")
  }
  const room = async () => {
    await answer()
    if (is.full) throw new Error("QuotaExceededError")
  }
  const shelf: DraftShelf = {
    async list() {
      await answer()
      return {
        drafts: [...drafts].flatMap(([slot, ats]) => [...ats.keys()].map((at) => [slot, at] as const)),
        marks: new Map(marks),
      }
    },
    async get(slot, at) {
      await answer()
      return unreadable.has(at) ? undefined : drafts.get(slot)?.get(at)
    },
    put(slot, at, draft, keepFrom) {
      let stopped = false
      const write = async () => {
        await room()
        await gate
        if (stopped && !is.unstoppable) throw new Error("stopped")
        const kept = [...(drafts.get(slot) ?? [])].filter(([one]) => one >= keepFrom)
        const tail = drafts.get(slot)?.get(at)?.text.slice(draft.text.length) ?? ""
        drafts.set(slot, new Map([...kept, [at, { ...draft, text: draft.text + tail }]]))
        marks.set(slot, { seen: Date.now() })
      }
      return {
        stored: write(),
        abort: () => {
          stopped = true
        },
      }
    },
    async drop(slot, at) {
      await answer()
      if (at !== undefined) return void drafts.get(slot)?.delete(at)
      drafts.delete(slot)
      marks.delete(slot)
    },
    async mark(slot, mark) {
      await room()
      marks.set(slot, mark)
    },
    onLost(run) {
      lost = run
    },
  }
  return {
    shelf,
    lose() {
      drafts.clear()
      marks.clear()
      lost()
    },
    drafts,
    marks,
    is,
    unreadable,
    hold() {
      gate = new Promise((done) => {
        release = done
      })
    },
    letGo: () => release(),
    texts: () => [...drafts.values()].flatMap((ats) => [...ats.values()].map(({ text }) => text)),
  }
}

export function browser(room = 200) {
  const used = { room }
  const items = storage()
  const local: DraftStorage = {
    ...items,
    get length() {
      return items.length
    },
    setItem: (key, value) => {
      const others = Array.from({ length: items.length }, (_, i) => items.key(i) as string).filter((one) => one !== key)
      const taken = others.reduce((sum, one) => sum + one.length + (items.getItem(one)?.length ?? 0), 0)
      const grows =
        key.length + value.length > (items.getItem(key) === null ? 0 : key.length + (items.getItem(key)?.length ?? 0))
      if (grows && taken + key.length + value.length > used.room) throw new Error("QuotaExceededError")
      items.setItem(key, value)
    },
  }
  const far = memoryShelf()
  const page = (session: DraftStorage = storage()) => windowDrafts(session, local, longDrafts(far.shelf)).drafts
  return { ...far, local, used, page }
}
