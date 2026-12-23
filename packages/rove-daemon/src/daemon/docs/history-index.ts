import { lstatSync, mkdirSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { TextFileError, readTextFile, writeTextFile } from "../../text-file.ts"
import type { DocTarget, DocVersion } from "../contracts/doc-contracts.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { writeTextAtomicSync } from "../infra/json-file.ts"

export interface StoredVersion extends DocVersion {
  readonly began?: string
  readonly tries?: number
  readonly told?: true
}

export interface DocStat {
  readonly ino: number
  readonly birth: number
  readonly mtime: number
  readonly looked: number
  readonly size: number
}

export interface DocRecord {
  name: string
  gone?: boolean
  seen?: DocStat
  target?: DocTarget
  page?: string
  versions: StoredVersion[]
}

export interface HistoryIndex {
  readonly version: 1
  nextId: number
  docs: DocRecord[]
}

export const HISTORY_DIR = ".history"
export const MAX_VERSIONS_PER_DOC = 200
export const MAX_VERSIONS = 5000
export const MAX_HISTORY_BYTES = 256 * 1024 * 1024
export const MAX_GONE_DOCS = 50
const INDEX = "index.json"
const INDEX_MAX_BYTES = 32 * 1024 * 1024
const REV = /^[0-9a-f]{64}$/

export interface HistoryLimits {
  readonly perDoc: number
  readonly total: number
  readonly bytes: number
  readonly gone: number
}

export const HISTORY_LIMITS: HistoryLimits = {
  perDoc: MAX_VERSIONS_PER_DOC,
  total: MAX_VERSIONS,
  bytes: MAX_HISTORY_BYTES,
  gone: MAX_GONE_DOCS,
}

function validIndex(raw: unknown): raw is HistoryIndex {
  const index = raw as Partial<HistoryIndex> | null
  return (
    index?.version === 1 &&
    Number.isSafeInteger(index.nextId) &&
    Array.isArray(index.docs) &&
    index.docs.every(
      (doc) =>
        typeof doc?.name === "string" &&
        Array.isArray(doc.versions) &&
        doc.versions.length > 0 &&
        doc.versions.every((v) => Number.isSafeInteger(v?.id) && (v.rev === null || typeof v.rev === "string")),
    )
  )
}

const saved = (v: StoredVersion): v is StoredVersion & { rev: string } => v.rev !== null && !v.unsaved

function soonestReplaced(all: readonly StoredVersion[], from: readonly StoredVersion[]): StoredVersion {
  const lasted = (v: StoredVersion) => {
    const next = all[all.indexOf(v) + 1]
    return v.unsaved ? -1 : next ? Date.parse(next.at) - Date.parse(v.at) : Number.POSITIVE_INFINITY
  }
  return from.reduce((least, v) => (lasted(v) < lasted(least) ? v : least))
}

export function pruneIndex(index: HistoryIndex, limits: HistoryLimits): string[] {
  const refs = new Map<string, { uses: number; size: number }>()
  const freed: string[] = []
  let bytes = 0
  let total = 0
  for (const { versions } of index.docs) {
    total += versions.length
    for (const v of versions) {
      if (!saved(v)) continue
      const ref = refs.get(v.rev)
      if (ref) ref.uses++
      else {
        refs.set(v.rev, { uses: 1, size: v.size })
        bytes += v.size
      }
    }
  }
  const release = (v: StoredVersion) => {
    total--
    const ref = saved(v) ? refs.get(v.rev) : undefined
    if (!ref || v.rev === null || --ref.uses > 0) return
    bytes -= ref.size
    freed.push(v.rev)
  }
  const gone = index.docs.filter((doc) => doc.gone).sort((a, b) => lastId(a) - lastId(b))
  const forget = (doc: DocRecord) => {
    index.docs = index.docs.filter((other) => other !== doc)
    for (const v of doc.versions) release(v)
  }
  while (gone.length > limits.gone) forget(gone.shift() as DocRecord)

  const latest = (doc: DocRecord) => doc.versions.filter(saved).at(-1)
  const drop = (doc: DocRecord, v: StoredVersion) => {
    doc.versions = doc.versions.filter((other) => other !== v)
    release(v)
  }
  const spare = (doc: DocRecord) => doc.versions.filter((v) => v !== latest(doc) && v !== doc.versions.at(-1))
  for (const doc of index.docs) {
    const extra = doc.versions.length - limits.perDoc
    for (let i = 0; i < extra; i++) drop(doc, soonestReplaced(doc.versions, spare(doc)))
  }
  if (total > limits.total || bytes > limits.bytes) {
    const oldest = index.docs.flatMap((doc) => spare(doc).map((v) => ({ doc, v }))).sort((a, b) => a.v.id - b.v.id)
    for (const { doc, v } of oldest) {
      if (total <= limits.total && bytes <= limits.bytes) break
      drop(doc, v)
    }
  }
  while (bytes > limits.bytes && gone.length > 0) forget(gone.shift() as DocRecord)
  return freed
}

export const lastId = (doc: DocRecord): number => doc.versions.at(-1)?.id ?? 0

export class HistoryFiles {
  readonly dir: string

  constructor(private readonly folder: string) {
    this.dir = join(folder, HISTORY_DIR)
  }

  private ready(create: boolean): boolean {
    if (lstatSync(this.folder, { throwIfNoEntry: false })?.isDirectory() === false)
      throw new TextFileError("DOC_UNSAFE", `${this.folder} is not a plain folder`)
    const stat = lstatSync(this.dir, { throwIfNoEntry: false })
    if (stat?.isDirectory()) return true
    if (stat) throw new TextFileError("DOC_UNSAFE", `${this.dir} is not a plain folder`)
    if (create) mkdirSync(this.dir, { mode: 0o700 })
    return create
  }

  load(): HistoryIndex {
    const empty: HistoryIndex = { version: 1, nextId: 1, docs: [] }
    const disk = this.ready(false) ? readTextFile(this.dir, INDEX, INDEX_MAX_BYTES) : null
    if (!disk) return empty
    try {
      const raw: unknown = JSON.parse(disk.text)
      if (validIndex(raw)) return raw
    } catch (err) {
      logDaemonInfo("doc-history", `${this.dir}/${INDEX} does not parse: ${String(err)}`)
    }
    const aside = join(this.dir, `index.broken-${Date.now()}.json`)
    renameSync(join(this.dir, INDEX), aside)
    logDaemonInfo("doc-history", `started a new history; the unreadable one is ${aside}`)
    return empty
  }

  save(index: HistoryIndex): void {
    this.saveJson(INDEX, index)
  }

  saveJson(name: string, value: unknown): void {
    this.ready(true)
    writeTextAtomicSync(join(this.dir, name), `${JSON.stringify(value)}\n`, 0o600)
  }

  readJson(name: string): unknown {
    const disk = this.ready(false) ? readTextFile(this.dir, name, INDEX_MAX_BYTES) : null
    if (!disk) return null
    try {
      return JSON.parse(disk.text)
    } catch (err) {
      logDaemonInfo("doc-history", `${this.dir}/${name} does not parse: ${String(err)}`)
      return null
    }
  }

  keep(rev: string, text: string): void {
    this.ready(true)
    const name = `${rev}.md`
    const wrote = writeTextFile(this.dir, name, text, null)
    if ("conflict" in wrote)
      writeTextFile(this.dir, name, text, wrote.conflict?.rev ?? null, { force: true, overNotText: true })
  }

  read(rev: string): string | null {
    if (!REV.test(rev) || !this.ready(false)) return null
    const disk = readTextFile(this.dir, `${rev}.md`)
    return disk?.rev === rev && !disk.readOnly ? disk.text : null
  }

  drop(revs: readonly string[]): void {
    if (!this.ready(false)) return
    for (const rev of revs) if (REV.test(rev)) rmSync(join(this.dir, `${rev}.md`), { force: true })
  }
}
