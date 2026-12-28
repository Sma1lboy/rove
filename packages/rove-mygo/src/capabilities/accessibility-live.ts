import { document } from "../dom/document.ts"
import { attr, drawnText, invisible, parts, tidy, unseen } from "./accessibility-name.ts"

const REGIONS = '[aria-live],[role="alert"],[role="status"],[role="log"],output'
const CHAT = '[data-tp-part="transcript-thread"]'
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
    if (el !== region && el.matches(REGIONS)) return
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

function carry(before: Map<any, Words>, now: Map<any, Words>) {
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
    else if (i < first) words.read = words.text.length
    i++
  }
}

function unread(words: Map<any, Words>, all: boolean): string {
  const said: string[] = []
  const left = [...words.values()].filter((x) => !x.mute && x.read < x.text.length)
  for (const x of left) {
    const rest = x.text.slice(x.read)
    const ready = all || x !== left.at(-1) ? rest : (SENTENCES.exec(rest)?.[0] ?? "")
    x.read += ready.length
    said.push(tidy(ready))
  }
  return said.filter(Boolean).join("\n")
}

export class LiveRegions {
  private regions = new Map<any, Region>()
  private started = false

  look(now: number): { spoken: Spoken[]; again: number } {
    const spoken: Spoken[] = []
    let again = 0
    const found = new Set<any>(document.querySelectorAll(REGIONS))
    for (const chat of document.querySelectorAll(CHAT)) found.add(chat)
    for (const el of this.regions.keys()) if (!found.has(el)) this.regions.delete(el)
    for (const el of found) {
      const role = attr(el, "role")
      const chat = el.matches(CHAT)
      const how = attr(el, "aria-live") || (role === "alert" ? "assertive" : "polite")
      if (how === "off" || (!el.C && !this.regions.has(el))) continue
      if (el.closest('[aria-busy="true"]')) {
        if (!this.regions.get(el)?.words.size) this.regions.delete(el)
        continue
      }
      const atomic = el.at.has("aria-atomic")
        ? attr(el, "aria-atomic") === "true"
        : !chat && (/^(alert|status)$/.test(role) || el.localName === "output")
      const text = this.region(el, chat, atomic, role === "alert", now)
      if (text) spoken.push({ text, now: how === "assertive" })
      if (this.regions.get(el)?.waiting) again = SETTLED / 2
    }
    this.started = true
    return { spoken, again }
  }

  private region(el: any, chat: boolean, atomic: boolean, alert: boolean, now: number): string {
    const words = wordsIn(el, chat)
    const whole = [...words.values()].map((x) => x.text).join("\n")
    const was = this.regions.get(el)
    if (!was || (chat && !was.words.size)) {
      const quiet = !alert || !this.started
      for (const x of words.values()) if (quiet) x.read = x.text.length
      this.regions.set(el, { words, whole: quiet ? whole : "", changed: now, spoke: 0, waiting: false })
      return alert && !quiet ? this.say(el, words, whole, now) : ""
    }
    if (atomic) {
      if (whole !== [...was.words.values()].map((x) => x.text).join("\n")) was.changed = now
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
    const text = now - was.spoke >= PAUSE ? unread(words, settled) : ""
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
