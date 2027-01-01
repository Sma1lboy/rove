import { selectorOf } from "../browser-pick-page.ts"
import { desktopBrowser } from "../desktop-browser.ts"
import { type Mark, type MarkAsk, type MarkSaid, markInPage } from "./mark-page.ts"
import { placesIn } from "./mark-places.ts"
import { shotsOf } from "./mark-shots.ts"

const AGAIN_MS = 300
const MOST_MARKS = 1000
const MOST_ADDRESS = 8192

export type HearMarks = (said: MarkSaid | "here" | "gone" | "silent") => void

export interface MarkLine {
  readonly ask: (asked: MarkAsk) => void
  readonly stop: () => void
}

const KINDS: readonly unknown[] = ["pen", "box", "text"]
const MOST_PLACE = 1_000_000
const MOST_PATH = 200_000
const MOST_WORDS = 2000
const MOST_SELECTOR = 1000

function markOf(raw: unknown): Mark[] {
  if (!raw || typeof raw !== "object") return []
  const { kind, at, d, text, w, h, x, y, dx, dy } = raw as Partial<Record<keyof Mark, unknown>>
  const place = (n: unknown): n is number => typeof n === "number" && Math.abs(n) <= MOST_PLACE
  const size = (n: unknown) => n === undefined || (place(n) && n >= 0)
  if (!KINDS.includes(kind) || typeof at !== "string" || at.length > MOST_SELECTOR) return []
  if (!place(x) || !place(y) || !place(dx) || !place(dy) || !size(w) || !size(h)) return []
  if (d !== undefined && !(typeof d === "string" && d.length <= MOST_PATH && /^[ML\d .e-]*$/.test(d))) return []
  if (text !== undefined && !(typeof text === "string" && text.length <= MOST_WORDS)) return []
  return [
    {
      kind: kind as Mark["kind"],
      at,
      x,
      y,
      dx,
      dy,
      ...(d === undefined ? {} : { d }),
      ...(text === undefined ? {} : { text }),
      ...(w === undefined ? {} : { w: w as number }),
      ...(h === undefined ? {} : { h: h as number }),
    },
  ]
}

export function markSaidOf(raw: unknown): MarkSaid | null {
  if (!raw || typeof raw !== "object") return null
  const said = raw as {
    readonly marks?: unknown
    readonly on?: unknown
    readonly shot?: Record<string, unknown> | null
  }
  if (Array.isArray(said.marks))
    return {
      marks: said.marks.slice(0, MOST_MARKS).flatMap(markOf),
      on: typeof said.on === "string" ? said.on.slice(0, MOST_ADDRESS) : "",
    }
  if (!said.shot || typeof said.shot !== "object") return null
  const count = (n: unknown) => (Number.isInteger(n) ? Math.min(MOST_MARKS, Math.max(0, Number(n))) : 0)
  const part = (n: unknown, or: number) => (typeof n === "number" && n >= 0 && n <= 1 ? n : or)
  const { seen, left, missed, top, bottom, from, to, lap, head, foot, same } = said.shot
  const rows = part(bottom, 1) > part(top, 0) ? { top: part(top, 0), bottom: part(bottom, 1) } : { top: 0, bottom: 1 }
  const cols = part(to, 1) > part(from, 0) ? { from: part(from, 0), to: part(to, 1) } : { from: 0, to: 1 }
  return {
    shot: {
      seen: seen === true,
      left: count(left),
      missed: count(missed),
      ...rows,
      ...cols,
      lap: part(lap, 0),
      head: head === true,
      foot: foot === true,
      same: same === true,
    },
  }
}

export const MARK_SOURCE = `(() => {
  if (window.__roveMark) return "same"
  const said = []
  let give = null
  const hear = (${markInPage})(window, ${selectorOf}, ${placesIn}, ${shotsOf}, (one) => { said.push(one); give?.() })
  window.__roveMark = {
    hear,
    next: () => new Promise((done) => {
      give?.(true)
      const mine = (over) => {
        if (!over && said.length === 0) return
        give = null
        done(over ? [] : said.splice(0))
      }
      give = mine
      mine()
    }),
  }
  return "new"
})()`

const NEXT = "window.__roveMark ? window.__roveMark.next() : null"

export function nativeMarks(id: string, hear: HearMarks): MarkLine {
  const bridge = desktopBrowser()
  let turn = 0
  let over = false
  let loading = false
  const run = async () => {
    const mine = ++turn
    const on = () => !over && mine === turn
    try {
      const fresh = await bridge?.evaluate(id, MARK_SOURCE, true)
      if (on() && fresh === "new") hear("here")
      while (on()) {
        const got = await bridge?.evaluate(id, NEXT)
        if (!Array.isArray(got)) break
        if (!on()) return
        for (const one of got) {
          const said = markSaidOf(one)
          if (said) hear(said)
        }
      }
    } catch {}
    if (!on()) return
    hear("gone")
    setTimeout(() => on() && void run(), AGAIN_MS)
  }
  const off = bridge?.onState((info) => {
    if (info.id !== id) return
    if (loading && !info.loading) void run()
    loading = info.loading
  })
  const ask = (asked: MarkAsk) =>
    void bridge?.evaluate(id, `window.__roveMark?.hear(${JSON.stringify(asked)})`).catch(() => {})
  void run()
  return {
    ask,
    stop: () => {
      over = true
      off?.()
      void bridge?.evaluate(id, 'window.__roveMark?.hear({"stop":true}); delete window.__roveMark').catch(() => {})
    },
  }
}
