import { createHash, randomBytes } from "node:crypto"
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import { basename, join, relative } from "node:path"
import { acquireSync, releaseSync } from "../orchestrator/index/lockfile.ts"
import {
  type MemoryType,
  OPEN_TOPIC,
  bare,
  indexTopic,
  newTopic,
  reindexTopic,
  stampTopic,
  unindexTopic,
} from "./home/memory-lines.ts"
import { BOT_FILES, type BotFile, botHome, getBot } from "./store.ts"

export const FILE_LIMIT = 256 * 1024
const TOPIC = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u

function botFilePath(id: string, file: string, homeDir?: string): string {
  if (!BOT_FILES.includes(file as BotFile)) throw new Error(`not a bot file: ${file}`)
  if (!getBot(id, homeDir)) throw new Error(`no bot "${id}"`)
  return plainFile(join(botHome(id, homeDir), file))
}

let held: string | null = null

export function lockedHome<T>(id: string, homeDir: string | undefined, run: () => T): T {
  const path = join(botHome(id, homeDir), ".files.lock")
  if (held === path) return run()
  const token = acquireSync(path)
  held = path
  try {
    return run()
  } finally {
    held = null
    releaseSync(path, token)
  }
}

function readOrEmpty(path: string): string {
  try {
    return readFileSync(path, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return ""
    throw err
  }
}

function replace(path: string, text: string, name: string): void {
  if (Buffer.byteLength(text) > FILE_LIMIT) throw new Error(`${name} is over ${FILE_LIMIT / 1024} KB`)
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, text, { mode: 0o600 })
  renameSync(tmp, path)
}

export const readBotFile = (id: string, file: string, homeDir?: string): string =>
  readOrEmpty(botFilePath(id, file, homeDir))

export function writeBotFile(
  id: string,
  file: string,
  text: string,
  homeDir?: string,
  expected?: string,
): { conflict?: string } {
  const path = botFilePath(id, file, homeDir)
  return lockedHome(id, homeDir, () => {
    const current = expected === undefined ? "" : readOrEmpty(path)
    if (expected !== undefined && current !== expected) return { conflict: current }
    replace(path, text, file)
    return {}
  })
}

export const memoryVersion = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16)

function folderIn(home: string, name: string): string {
  const dir = join(home, name)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (relative(realpathSync(home), realpathSync(dir)) !== name)
    throw new Error(`${name}/ must be a folder in the bot's home`)
  return dir
}

function plainFile(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error(`${basename(path)} is a link; memory files must be plain files in the bot's home`)
  return path
}

export function topicAsSaved(id: string, topic: string, homeDir?: string): string {
  const same = (name: string) => name.toLowerCase() === topic.toLowerCase()
  if (same(OPEN_TOPIC)) return OPEN_TOPIC
  let saved: string[] = []
  try {
    saved = readdirSync(join(botHome(id, homeDir), "memory"))
      .filter((name) => name.endsWith(".md"))
      .map((name) => name.slice(0, -3))
  } catch {}
  return saved.includes(topic) ? topic : (saved.find(same) ?? topic)
}

export function memoryPath(id: string, topic?: string, homeDir?: string): string {
  if (!getBot(id, homeDir)) throw new Error(`no bot "${id}"`)
  const home = botHome(id, homeDir)
  if (topic === undefined) return plainFile(join(home, "MEMORY.md"))
  if (!TOPIC.test(topic)) throw new Error("a topic is letters, digits, - and _, at most 64")
  return plainFile(join(folderIn(home, "memory"), `${topic}.md`))
}

export interface MemoryRead {
  readonly path: string
  readonly text: string
  readonly version: string
}

export function readMemory(id: string, topic?: string, homeDir?: string): MemoryRead {
  const path = memoryPath(id, topic, homeDir)
  const text = readOrEmpty(path)
  return { path, text, version: memoryVersion(text) }
}

function commit(id: string, topic: string | undefined, path: string, before: string, text: string, homeDir?: string) {
  if (topic === undefined || topic === OPEN_TOPIC) {
    replace(path, text, topic ?? "MEMORY.md")
    return { path, text, version: memoryVersion(text) }
  }
  const next = before === text ? text : stampTopic(text)
  const index = memoryPath(id, undefined, homeDir)
  const listed = readOrEmpty(index)
  const relisted = reindexTopic(listed, topic, before, next)
  replace(path, next, topic)
  if (relisted !== listed) replace(index, relisted, "MEMORY.md")
  return { path, text: next, version: memoryVersion(next) }
}

export function createMemory(
  id: string,
  topic: string,
  given: { readonly type: MemoryType; readonly description: string; readonly text: string },
  homeDir?: string,
): MemoryRead {
  const path = memoryPath(id, topic, homeDir)
  const index = memoryPath(id, undefined, homeDir)
  if (!given.text.trim()) throw new Error("nothing to add")
  return lockedHome(id, homeDir, () => {
    if (lstatSync(path, { throwIfNoEntry: false }))
      throw new Error(`memory/${topic}.md already exists: read it with \`memory --topic ${topic}\` and change it`)
    const text = stampTopic(newTopic(topic, given.type, given.description, given.text))
    replace(path, text, topic)
    replace(index, indexTopic(readOrEmpty(index), topic, given.description), "MEMORY.md")
    return { path, text, version: memoryVersion(text) }
  })
}

export function deleteMemory(id: string, topic: string, homeDir?: string): MemoryRead {
  const path = memoryPath(id, topic, homeDir)
  const index = memoryPath(id, undefined, homeDir)
  return lockedHome(id, homeDir, () => {
    if (!lstatSync(path, { throwIfNoEntry: false })) throw new Error(`there is no memory/${topic}.md`)
    const text = readFileSync(path, "utf8")
    replace(index, unindexTopic(readOrEmpty(index), topic), "MEMORY.md")
    unlinkSync(path)
    return { path, text, version: memoryVersion(text) }
  })
}

export function appendMemory(id: string, topic: string | undefined, entry: string, homeDir?: string) {
  const note = entry.trim()
  if (!note) throw new Error("nothing to add")
  const path = memoryPath(id, topic, homeDir)
  return lockedHome(id, homeDir, () => {
    const text = readOrEmpty(path)
    const want = bare(note)
    const known = note.includes("\n") ? bare(text).includes(want) : text.split("\n").some((line) => bare(line) === want)
    if (known) return { path, text, version: memoryVersion(text), added: false }
    const next = `${text}${text && !text.endsWith("\n") ? "\n" : ""}${note}\n`
    return { ...commit(id, topic, path, text, next, homeDir), added: true }
  })
}

export function editMemory(
  id: string,
  topic: string | undefined,
  change: (text: string) => string,
  homeDir?: string,
): MemoryRead {
  const path = memoryPath(id, topic, homeDir)
  return lockedHome(id, homeDir, () => {
    const text = readOrEmpty(path)
    return commit(id, topic, path, text, change(text), homeDir)
  })
}

export type MemoryReplace =
  | (MemoryRead & { readonly replaced: true })
  | (MemoryRead & { readonly replaced: false; readonly kept: string })

export function replaceMemory(
  id: string,
  topic: string | undefined,
  text: string,
  expected: string,
  homeDir?: string,
): MemoryReplace {
  const path = memoryPath(id, topic, homeDir)
  return lockedHome(id, homeDir, () => {
    const current = readOrEmpty(path)
    if (memoryVersion(current) === expected) {
      if (topic !== undefined && topic !== OPEN_TOPIC && !lstatSync(path, { throwIfNoEntry: false }))
        throw new Error(
          `there is no memory/${topic}.md: make it with \`memory-add --topic ${topic} --type … --description "one line"\`, which also gives it a line in MEMORY.md`,
        )
      return { ...commit(id, topic, path, current, text, homeDir), replaced: true as const }
    }
    const home = botHome(id, homeDir)
    folderIn(home, "memory")
    const dir = folderIn(home, join("memory", "conflicts"))
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    const kept = join(dir, `${topic ?? "MEMORY"}-${stamp}-${randomBytes(4).toString("hex")}.md`)
    writeFileSync(kept, text, { mode: 0o600, flag: "wx" })
    return { path, text: current, version: memoryVersion(current), replaced: false as const, kept }
  })
}
