import { signedOut } from "../../unsent/pages.ts"
import { type Drafts, type Earlier, textDrafts } from "../text-drafts.ts"
import { type DraftStorage, PREFIX, dropDone, reach, readSlot } from "./draft-slots.ts"
import { keepOnLeaving } from "./leaving.ts"
import { DONE_KEPT_MS, type LongDrafts, browserLongDrafts } from "./long-drafts.ts"

const WINDOW = "rove.web.textWindow"

export function windowDrafts(tab: DraftStorage | null, storage: DraftStorage | null, long: LongDrafts | null = null) {
  const owner = Math.random().toString(36).slice(2)
  const earlier: Earlier = {}
  let lastOwner: { name: string; shared: boolean } | undefined
  try {
    const name = tab?.getItem(WINDOW)
    const last = (name?.startsWith("{") ? JSON.parse(name) : { owner: name }) as {
      owner?: string
      earlier?: Earlier
      left?: boolean
    }
    const shared = last.left !== true
    if (last.owner) lastOwner = { name: last.owner, shared }
    for (const [key, before] of Object.entries(last.earlier ?? {}))
      earlier[key] = { ...before, shared: shared || before.shared }
    const prefix = `${PREFIX}${last.owner} `
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const slot = storage?.key(i)
      const draft = slot?.startsWith(prefix) ? readSlot(storage, slot) : undefined
      if (slot && draft) earlier[slot.slice(prefix.length)] = { slot, at: draft.at, shared }
    }
    for (const [key, { slot, at, long: kept }] of Object.entries(earlier))
      if (!(kept && long) && readSlot(storage, slot)?.at !== at) delete earlier[key]
    const own = Object.values(earlier).map(({ slot }) => slot)
    dropDone(storage, DONE_KEPT_MS, own)
  } catch {}
  const claim = (left = false) => {
    try {
      tab?.setItem(WINDOW, JSON.stringify({ owner, earlier, left }))
    } catch {}
  }
  claim()
  return { drafts: textDrafts(storage, owner, earlier, claim, long, lastOwner), claim }
}

function browserDrafts(): Drafts {
  const { drafts, claim } = windowDrafts(
    reach(() => sessionStorage),
    reach(() => localStorage),
    browserLongDrafts(),
  )
  if (typeof addEventListener === "function" && typeof document !== "undefined")
    keepOnLeaving(drafts, claim, globalThis, () => document.visibilityState === "hidden", signedOut)
  return drafts
}

export const DRAFTS: Drafts = browserDrafts()
