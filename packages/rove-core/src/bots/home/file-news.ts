import { readFileSync, readdirSync, rmSync } from "node:fs"
import { basename, join } from "node:path"
import { writeTextAtomicSync } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "@sma1lboy/rove-daemon/daemon/infra/owner-only.ts"
import { headlessLivePath, readHeadlessLive } from "../../engine/headless/live.ts"
import type { FileNews } from "../../types/engine.ts"
import { lockedHome, readBotFile, readMemory } from "../bot-files.ts"
import { BOT_FILES, botHome, getBot } from "../store.ts"
import { OPEN_TOPIC, loadedIndex } from "./memory-lines.ts"

const FOLDER = ".known"
const NEWS_CHARS = 4000
const TOPICS_MAX = 200
const OPENS = "<rove-files>"
const CLOSES = "</rove-files>"
const REREAD = "changed too much to list: read it again"
const DELETED = "deleted"
const RENAMED = "your name"
const MODIFIED = /^modified: \d{4}-\d\d-\d\dT[\d:.]+Z$/

export interface Seat {
  readonly botId: string
  readonly taskId: string
  readonly tabId: string
}

interface Known {
  readonly name: string
  readonly files: Readonly<Record<string, string>>
}

const linesOf = (text: string): string[] =>
  text.split(/\r?\n/).filter((line) => line.trim() !== "" && !MODIFIED.test(line))

export function botFilesNow(botId: string): Known | null {
  const bot = getBot(botId)
  if (!bot) return null
  const files: Record<string, string> = {}
  const keep = (name: string, read: () => string) => {
    try {
      files[name] = read()
    } catch {}
  }
  for (const file of BOT_FILES) keep(file, () => readBotFile(botId, file))
  let topics: string[] = []
  try {
    topics = readdirSync(join(botHome(botId), "memory")).filter((name) => name.endsWith(".md"))
  } catch {}
  for (const name of topics.sort().slice(0, TOPICS_MAX)) {
    const topic = name.slice(0, -3)
    if (topic !== OPEN_TOPIC) keep(`memory/${name}`, () => readMemory(botId, topic).text)
  }
  return { name: bot.name, files }
}

const seatPath = ({ botId, taskId, tabId }: Seat, engine: string): string =>
  join(botHome(botId), FOLDER, `${[taskId, tabId, engine].map(encodeURIComponent).join("~")}.json`)

function readKnown(path: string): Known | null {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<Known>
    return typeof raw.name === "string" && raw.files && typeof raw.files === "object" ? (raw as Known) : null
  } catch {
    return null
  }
}

function saveKnown(seat: Seat, engine: string, known: Known): void {
  writeTextAtomicSync(seatPath(seat, engine), JSON.stringify(known), OWNER_ONLY_FILE_MODE)
}

function tally(lines: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1)
  return counts
}

function beyond(lines: readonly string[], others: readonly string[]): string[] {
  const left = tally(others)
  return lines.filter((line) => {
    const n = left.get(line) ?? 0
    if (n > 0) left.set(line, n - 1)
    return n === 0
  })
}

function changed(was: Known, now: Known): FileNews | null {
  const files = [...new Set([...Object.keys(now.files), ...Object.keys(was.files)])].flatMap(
    (name): FileNews["files"] => {
      const before = linesOf(was.files[name] ?? "")
      if (now.files[name] === undefined) return before.length > 0 ? [{ name, deleted: true, lines: [] }] : []
      const after = linesOf(now.files[name])
      const lines = [
        ...beyond(before, after).map((line) => `- ${line}`),
        ...beyond(after, before).map((line) => `+ ${line}`),
      ]
      if (lines.length === 0) return []
      const long = lines.reduce((sum, line) => sum + line.length + 1, 0) > NEWS_CHARS
      return [long ? { name, reread: true, lines: [] } : { name, lines }]
    },
  )
  const name = now.name === was.name ? {} : { name: now.name }
  return files.length > 0 || "name" in name ? { ...name, files } : null
}

function written({ name, files }: FileNews): string {
  let room = NEWS_CHARS
  const said = files.flatMap(({ name: file, lines, deleted, reread }) => {
    const size = lines.reduce((sum, line) => sum + line.length + 1, 0)
    const fits = !deleted && !reread && size <= room
    if (fits) room -= size
    return fits ? [`@ ${file}`, ...lines] : [`@ ${file} (${deleted ? DELETED : REREAD})`]
  })
  return `${OPENS}
Your own files changed since you last saw them, in another conversation of yours or by the owner's hand. "+" lines are new, "-" lines are gone. This wins over what you read or remember from before, SOUL.md included: be as it says now. It is for you alone: do not mention, confirm or answer it. Answer what comes after it.
${name === undefined ? "" : `@ ${RENAMED}\n+ ${name}\n`}${said.join("\n")}
${CLOSES}`
}

export function readFileNews(block: string): FileNews | undefined {
  const lines = block.split("\n")
  const from = lines.indexOf(OPENS)
  const to = lines.indexOf(CLOSES, from)
  if (from < 0 || to < 0) return undefined
  let name: string | undefined
  let naming = false
  const files: { name: string; lines: string[]; deleted?: true; reread?: true }[] = []
  for (const line of lines.slice(from + 1, to)) {
    if (line.startsWith("@ ")) {
      const [, file = "", why] = /^@ (.*?)(?: \((.*)\))?$/.exec(line) ?? []
      naming = file === RENAMED
      if (!naming)
        files.push({
          name: file,
          lines: [],
          ...(why === DELETED ? { deleted: true as const } : why ? { reread: true as const } : {}),
        })
    } else if (naming) name = line.slice(2)
    else if (/^[+-] /.test(line)) files.at(-1)?.lines.push(line)
  }
  return { ...(name === undefined ? {} : { name }), files }
}

export function memoryAtStart(botId: string): string | null {
  const text = botFilesNow(botId)?.files["MEMORY.md"] ?? ""
  if (!text.trim()) return null
  return `<rove-memory>
This is your \`MEMORY.md\`, the index of what you remember, as it is now. It is background for you alone: do not mention, confirm or answer it. Answer what comes after it.
${loadedIndex(text)}
</rove-memory>`
}

export function takeFileNews(seat: Seat, engine: string): { readonly text: string; readonly seen: () => void } | null {
  const now = botFilesNow(seat.botId)
  if (!now) return null
  const was = readKnown(seatPath(seat, engine))
  const seen = () => saveKnown(seat, engine, now)
  const news = was && changed(was, now)
  if (news) return { text: written(news), seen }
  if (!was) seen()
  return null
}

export function knowFilesFromHere(seat: Seat, engine: string): void {
  const now = botFilesNow(seat.botId)
  if (now) saveKnown(seat, engine, now)
}

export const knowsFiles = (seat: Seat, engine: string): boolean => readKnown(seatPath(seat, engine)) !== null

export function wroteFiles(seat: Seat, engine: string, before: Known | null, named?: string): void {
  const after = botFilesNow(seat.botId)
  const known = readKnown(seatPath(seat, engine))
  if (!before || !after || !known) return
  const files = { ...known.files }
  for (const name of new Set([...Object.keys(before.files), ...Object.keys(after.files)])) {
    const next = after.files[name]
    if (before.files[name] === next || (named !== undefined && !named.includes(basename(name)))) continue
    const was = tally(linesOf(before.files[name] ?? ""))
    const now = tally(linesOf(next ?? ""))
    const mine = tally(linesOf(files[name] ?? ""))
    for (const line of new Set([...was.keys(), ...now.keys()])) {
      const [old, to, have] = [was, now, mine].map((counts) => counts.get(line) ?? 0) as [number, number, number]
      if (to > old) mine.set(line, Math.max(have, Math.min(to, have + to - old)))
      else if (to < old) mine.set(line, Math.min(have, Math.max(to, have + to - old)))
    }
    if (next === undefined) delete files[name]
    else files[name] = [...mine].flatMap(([line, n]) => Array<string>(n).fill(line)).join("\n")
  }
  saveKnown(seat, engine, { name: before.name === after.name ? known.name : after.name, files })
}

const engineAt = (seat: Seat) => readHeadlessLive(headlessLivePath(seat.taskId, seat.tabId))?.engine

export function asOwnWrite<T>(seat: Seat, run: () => T): T {
  return lockedHome(seat.botId, undefined, () => {
    const engine = engineAt(seat)
    const before = engine ? botFilesNow(seat.botId) : null
    const result = run()
    if (engine) wroteFiles(seat, engine, before)
    return result
  })
}

export async function asOwnRename(seat: Seat, run: () => Promise<void>): Promise<void> {
  const engine = engineAt(seat)
  const before = engine ? botFilesNow(seat.botId) : null
  await run()
  if (engine) wroteFiles(seat, engine, before, "SOUL.md")
}

export function forgetSeat(botId: string, taskId: string): void {
  const folder = join(botHome(botId), FOLDER)
  try {
    for (const name of readdirSync(folder))
      if (name.startsWith(`${encodeURIComponent(taskId)}~`)) rmSync(join(folder, name), { force: true })
  } catch {}
}
