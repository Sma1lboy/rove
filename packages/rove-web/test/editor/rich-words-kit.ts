import type { Node as PmNode } from "@tiptap/pm/model"
import { windowDrafts } from "../../src/editor/drafts/window-drafts.ts"
import type { TextSource } from "../../src/editor/text-doc.ts"
import type { DraftStorage, Drafts } from "../../src/editor/text-drafts.ts"

const TOKEN = /[au][A-Z]{4}z/g
export const decoded = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/[*_~`\\]/g, "")
export const tokens = (text: string): string[] => decoded(text).match(TOKEN) ?? []
export const mineIn = (text: string): string[] => tokens(text).filter((one) => one.startsWith("u"))
export const textOf = (doc: PmNode): string =>
  doc.textBetween(0, doc.content.size, "\n", (leaf) => leaf.attrs.source ?? " ")

export const brokenUp = (one: string, text: string) =>
  text.includes(one) ||
  Array.from({ length: one.length - 1 }, (_, i) => [one.slice(0, i + 1), one.slice(i + 1)] as const).some(
    ([head, tail]) =>
      new RegExp(`${head}[^]{1,80}?${tail}`).test(text) ||
      (new RegExp(`${head}(?=\\s|$)`).test(text) && new RegExp(`(?:^|\\s)${tail}`).test(text)),
  )

export const halfLeft = (one: string, text: string) =>
  text.includes(one.slice(0, 3)) ||
  text.includes(one.slice(3)) ||
  [2, 3, 4, 5].some((i) => new RegExp(`\\b(?:${one.slice(0, i)}|${one.slice(i - 1)})\\b`).test(text))

export const MARKS = ["*", "_", "# ", "<", "|", "\\", "&", "[", "]", "`", "1. ", "- ", "~", ">", "  "]

export const blocksOf = (word: () => string): (() => string)[] => [
  () => `${word()} plain **bold ${word()}** text`,
  () => `## ${word()} heading`,
  () => `- ${word()} one\n- ${word()} two\n  - ${word()} inner\n- ${word()} three`,
  () => `* ${word()} star\n* ${word()} star`,
  () => `1. ${word()} first\n2. ${word()} second`,
  () => `- [ ] ${word()} open\n- [x] ${word()} done`,
  () => `| ${word()} | b |\n|:--|--:|\n| ${word()} | 1 |\n| ${word()} | 2 |`,
  () => `\`\`\`ts\nconst ${word()} = 1\n${word()}()\n\`\`\``,
  () => `> ${word()} quoted\n> ${word()} more`,
  () => `<div align="center">${word()}</div>`,
  () => `${word()} title\n===`,
  () => `${word()} soft\n${word()} break  \n${word()} hard`,
  () => `See [${word()}][ref] and \`${word()}\``,
]

export function randomFrom(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const below = (n: number) => Math.floor(next() * n)
  const byWeight = <T>(from: readonly (readonly [number, T])[]): T => {
    let at = below(from.reduce((sum, [weight]) => sum + weight, 0))
    let i = 0
    while (at >= (from[i]?.[0] ?? 0)) at -= from[i++]?.[0] ?? 0
    return (from[i] as readonly [number, T])[1]
  }
  return {
    below,
    chance: (p: number) => next() < p,
    pick: <T>(from: readonly T[]): T => from[below(from.length)] as T,
    byWeight,
  }
}

export function fakeClock() {
  const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, now: Date.now }
  let [now, last] = [1_000_000, 0]
  const due = new Map<number, { at: number; run: () => void }>()
  const set = (run: () => void, ms = 0) => {
    due.set(++last, { at: now + ms, run })
    return last
  }
  Object.assign(globalThis, { setTimeout: set, clearTimeout: (id: number) => void due.delete(id) })
  Date.now = () => now
  const settle = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve()
  }
  return {
    async pass(ms: number) {
      const until = now + ms
      await settle()
      for (;;) {
        const first = [...due].filter(([, one]) => one.at <= until).sort(([a, x], [b, y]) => x.at - y.at || a - b)[0]
        if (!first) break
        due.delete(first[0])
        now = Math.max(now, first[1].at)
        first[1].run()
        await settle()
      }
      now = Math.max(now, until)
    },
    restore() {
      Object.assign(globalThis, { setTimeout: real.setTimeout, clearTimeout: real.clearTimeout })
      Date.now = real.now
    },
  }
}

export const ACTS = ["delete", "add", "move", "word", "word", "rewrite", "line"] as const

export function changeBlock(
  all: string[],
  i: number,
  act: (typeof ACTS)[number],
  { below, pick }: ReturnType<typeof randomFrom>,
  word: () => string,
): void {
  const block = all[i] as string
  const lines = block.split("\n")
  const known = tokens(block)
  if (act === "delete" || act === "move") all.splice(i, 1)
  if (act === "add") all.splice(below(all.length + 1), 0, pick(blocksOf(word))())
  if (act === "move") all.splice(below(all.length + 1), 0, block)
  if (act === "word" && known.length) all[i] = block.replace(pick(known), (one) => `${one} ${word()}`)
  if (act === "rewrite") all[i] = pick(blocksOf(word))()
  if (act === "line" && lines.length > 2 && /^[-*\d]/.test(block)) {
    lines.splice(below(lines.length), 1)
    all[i] = lines.join("\n")
  }
}

export function tokenMaker(typed: Set<string>): (who: "a" | "u") => string {
  let made = 0
  return (who) => {
    let [n, out] = [(++made * 7919) % 456976, ""]
    for (let i = 0; i < 4; i++) {
      out += String.fromCharCode(65 + (n % 26))
      n = Math.floor(n / 26)
    }
    if (who === "u") typed.add(`u${out}z`)
    return `${who}${out}z`
  }
}

export function pageOf(
  tab: DraftStorage,
  disks: DraftStorage,
): {
  readonly drafts: Drafts
  reach(source: TextSource): TextSource
  die(): void
} {
  let dead = false
  const own: DraftStorage = {
    getItem: (key) => disks.getItem(key),
    setItem: (key, value) => void (dead || disks.setItem(key, value)),
    removeItem: (key) => void (dead || disks.removeItem(key)),
    key: (i) => disks.key(i),
    get length() {
      return disks.length
    },
  }
  const { drafts, claim } = windowDrafts(tab, own)
  const die = () => {
    claim(true)
    dead = true
  }
  const answer = async <T>(asked: Promise<T>): Promise<T> => {
    const [got] = await Promise.allSettled([asked])
    return dead ? new Promise<T>(() => {}) : got.status === "fulfilled" ? got.value : Promise.reject(got.reason)
  }
  const reach = (source: TextSource): TextSource => ({
    ...source,
    read: (known) => answer(source.read(known)),
    write: (text, base) => answer(source.write(text, base)),
  })
  return { drafts, reach, die }
}

export async function trouble(
  disk: { rev: number; refuses: boolean; unreadable: boolean; gone: boolean },
  { below, chance }: ReturnType<typeof randomFrom>,
  clock: ReturnType<typeof fakeClock>,
  note: (name: string) => void,
): Promise<void> {
  if (chance(0.03)) {
    disk.refuses = !disk.refuses
    note(disk.refuses ? "writes refused" : "writes allowed")
  }
  if (chance(0.02)) {
    disk.unreadable = true
    note("unreadable")
    await clock.pass(below(4000))
  } else if (chance(0.02)) {
    disk.gone = true
    note("file deleted")
    await clock.pass(below(4000))
  } else if (disk.gone && chance(0.5)) {
    disk.gone = false
    disk.rev++
    note("file back")
  } else if (disk.unreadable && chance(0.5)) {
    disk.unreadable = false
    note("readable")
  }
}
