import { attr, drawnText, invisible, parts, tidy, unseen } from "./accessibility-name.ts"
import { isRegion } from "./accessibility-tree.ts"

const RECENT = 3
const CONTROL = /^(button|select|textarea|input|svg)$/
const SETTLED = 700
const PAUSE = 1500
const SENTENCES = /[\s\S]*(?:[.!?…](?=\s)|[。！？])/

interface Words {
  text: string
  read: number
  mute: boolean
}

interface Region {
  words: Map<any, Words>
  whole: string
  changed: number
  spoke: number
  waiting: boolean
}

export interface Spoken {
  text: string
  now: boolean
}

function muted(el: any, before: boolean): boolean {
  const part = attr(el, "data-tp-part")
  if (part === "live-text") return false
  if (part === "entry-text") return el.closest("[data-role]")?.at.get("data-role") !== "assistant"
  return el.at.has("data-role") ? attr(el, "data-role") !== "assistant" || el.at.has("data-index") : before
}

function wordsIn(region: any, chat: boolean): Map<any, Words> {
  const words = new Map<any, Words>()
  const walk = (el: any, line: any, mute: boolean) => {
    if (unseen(el) || CONTROL.test(el.localName)) return
    if (el !== region && isRegion(el)) return
    const inner = el.C.display.startsWith("inline") ? line : el
    const quiet = chat && muted(el, mute)
    for (const part of parts(el)) {
      if (part.nodeType === 1) walk(part, inner, quiet)
      else if (part.nodeType === 3 && !invisible(el)) {
        const text = drawnText(part.str, el)
        const before = words.get(inner)
        if (before) before.text += before.text.endsWith(" ") ? text.trimStart() : text
        else if (text.trim()) words.set(inner, { text: text.trimStart(), read: 0, mute: quiet })
      }
    }
  }
  walk(region, region, chat)
  return words
}

function shared(a: string, b: string): number {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return i
}

const SURE = 12

function carry(before: Map<any, Words>, now: Map<any, Words>, earlier = true) {
  const gone = [...before].filter(([line]) => !now.has(line)).map(([, words]) => words)
  const first = [...now.keys()].findIndex((line) => before.has(line))
  let i = 0
  for (const [line, words] of now) {
    let was = before.get(line)
    if (!was) {
      const at = gone.findIndex((x) => shared(words.text, x.text) >= Math.min(SURE, x.text.length))
      if (at >= 0) was = gone.splice(at, 1)[0]
    }
    if (was) words.read = Math.min(was.read, shared(words.text, was.text))
    else if (earlier && i < first) words.read = words.text.length
    i++
  }
}

function unread(lines: Words[], all: boolean): string {
  const said: string[] = []
  const left = lines.filter((x) => !x.mute && x.read < x.text.length)
  for (const x of left) {
    const rest = x.text.slice(x.read)
    const ready = all || x !== left.at(-1) ? rest : (SENTENCES.exec(rest)?.[0] ?? "")
    x.read += ready.length
    said.push(tidy(ready))
  }
  return said.filter(Boolean).join("\n")
}

interface Chat {
  units: Map<any, Map<any, Words>>
  text: boolean
  changed: number
  spoke: number
  waiting: boolean
}

function unitsOf(chat: any): any[] {
  const units: any[] = []
  for (let block = chat.firstElementChild; block; block = block.nextElementSibling)
    if (!block.firstElementChild) units.push(block)
    else for (let unit = block.firstElementChild; unit; unit = unit.nextElementSibling) units.push(unit)
  return units
}

const wholeOf = (words: Map<any, Words>) => [...words.values()].map((x) => x.text).join("\n")
const NONE = new Map<any, Words>()

function quietly(unit: any): Map<any, Words> {
  const words = wordsIn(unit, true)
  for (const x of words.values()) x.read = x.text.length
  return words
}

const busy = (el: any): boolean => {
  for (let up = el; up; up = up.parentElement) if (up.at.get("aria-busy") === "true") return true
  return false
}

export class LiveRegions {
  private regions = new Map<any, Region>()
  private chats = new Map<any, Chat>()
  private held = new Set<any>()
  private started = false

  look(now: number, found: Set<any>, touched: Set<any>): { spoken: Spoken[]; again: number } {
    const spoken: Spoken[] = []
    let again = 0
    for (const el of found) {
      if (!el.isConnected) {
        for (const all of [found, this.regions, this.chats, this.held]) all.delete(el)
        continue
      }
      const chat = attr(el, "data-tp-part") === "transcript-thread"
      const known: Region | Chat | undefined = chat ? this.chats.get(el) : this.regions.get(el)
      if (known && !known.waiting && !touched.has(el) && !this.held.has(el)) continue
      const role = attr(el, "role")
      const how = attr(el, "aria-live") || (role === "alert" ? "assertive" : "polite")
      if (how === "off") continue
      if (busy(el)) {
        this.held.add(el)
        continue
      }
      this.held.delete(el)
      const atomic = el.at.has("aria-atomic")
        ? attr(el, "aria-atomic") === "true"
        : /^(alert|status)$/.test(role) || el.localName === "output"
      const text = chat ? this.chat(el, touched, now) : this.region(el, atomic, role === "alert", now)
      if (text) spoken.push({ text, now: how === "assertive" })
      if ((chat ? this.chats : this.regions).get(el)?.waiting) again = SETTLED / 2
    }
    this.started = true
    return { spoken, again }
  }

  private open(el: any, units: any[], now: number): string {
    const recent = new Set(units.slice(-RECENT))
    this.chats.set(el, {
      units: new Map(units.map((unit) => [unit, recent.has(unit) ? quietly(unit) : NONE])),
      text: units.some((unit) => unit.textContent.trim() !== ""),
      changed: now,
      spoke: 0,
      waiting: false,
    })
    return ""
  }

  private chat(el: any, touched: Set<any>, now: number): string {
    const units = unitsOf(el)
    const was = this.chats.get(el)
    const first = was ? units.findIndex((unit) => was.units.has(unit)) : -1
    if (!was?.text || first < 0) return this.open(el, units, now)
    const before = new Map<any, Words>()
    const lines = new Map<any, Words>()
    const next = new Map<any, Map<any, Words>>()
    let same = true
    units.forEach((unit, i) => {
      const old = was.units.get(unit)
      if (old && !touched.has(unit)) next.set(unit, old)
      else if (i < first || old === NONE) next.set(unit, quietly(unit))
      else {
        const words = wordsIn(unit, true)
        next.set(unit, words)
        for (const [line, x] of words) lines.set(line, x)
        for (const [line, x] of old ?? NONE) before.set(line, x)
        same &&= !!old && wholeOf(old) === wholeOf(words)
      }
    })
    for (const [unit, words] of was.units) if (!next.has(unit)) for (const [line, x] of words) before.set(line, x)
    carry(before, lines, false)
    if (!same) was.changed = now
    was.units = next
    const settled = now - was.changed >= SETTLED
    const all = [...next.values()].flatMap((words) => (words.size ? [...words.values()] : []))
    const text = now - was.spoke >= PAUSE ? unread(all, settled) : ""
    if (text) was.spoke = now
    was.waiting = all.some((x) => !x.mute && x.read < x.text.length)
    return text
  }

  private region(el: any, atomic: boolean, alert: boolean, now: number): string {
    const words = wordsIn(el, false)
    const whole = wholeOf(words)
    const was = this.regions.get(el)
    if (!was) {
      const quiet = !alert || !this.started
      for (const x of words.values()) if (quiet) x.read = x.text.length
      this.regions.set(el, { words, whole: quiet ? whole : "", changed: now, spoke: 0, waiting: false })
      return alert && !quiet ? this.say(el, words, whole, now) : ""
    }
    if (atomic) {
      if (whole !== wholeOf(was.words)) was.changed = now
      was.words = words
      was.waiting = whole !== was.whole
      if (!was.waiting || (!alert && now - was.changed < SETTLED / 2)) return ""
      return this.say(el, words, whole, now)
    }
    carry(was.words, words)
    if (whole !== was.whole) was.changed = now
    was.words = words
    was.whole = whole
    const settled = now - was.changed >= SETTLED
    const text = now - was.spoke >= PAUSE ? unread([...words.values()], settled) : ""
    if (text) was.spoke = now
    was.waiting = [...words.values()].some((x) => !x.mute && x.read < x.text.length)
    return text
  }

  private say(el: any, words: Map<any, Words>, whole: string, now: number): string {
    this.regions.set(el, { words, whole, changed: now, spoke: now, waiting: false })
    for (const x of words.values()) x.read = x.text.length
    return tidy(whole)
  }
}
