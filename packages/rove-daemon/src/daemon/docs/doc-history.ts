import { lstatSync, readdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { type DiskText, TextFileError, readTextFile, writeTextFile } from "../../text-file.ts"
import type {
  DocAction,
  DocAuthor,
  DocChanges,
  DocSection,
  DocSource,
  DocVersion,
  DocVersions,
  ListedHistory,
  RestoredText,
} from "../contracts/doc-contracts.ts"
import { logDaemonInfo } from "../infra/crash-log.ts"
import { docPatch, docSections } from "./doc-diff.ts"
import {
  type DocRecord,
  type DocStat,
  HISTORY_LIMITS,
  HistoryFiles,
  type HistoryIndex,
  type HistoryLimits,
  type StoredVersion,
  lastId,
  pruneIndex,
} from "./history-index.ts"
import { copyToTrash, docName } from "./project-docs.ts"

const MERGE_GAP_MS = 60_000
const MERGE_SPAN_MS = 5 * 60_000
const STILL_WRITING_MS = 1_000
const OLD_FILE_MS = 10 * 60_000
export const AUTHOR_TRIES = 5

export interface DocChange {
  readonly folder: string
  readonly name: string
  readonly from: number | null
  readonly to: number
  readonly by: DocAuthor
  readonly action: DocAction
}

export interface OpenVersion {
  readonly version: DocVersion
  readonly previous: DocVersion | null
  readonly before: string
  readonly after: string
}

export interface Doing {
  readonly names: readonly string[]
  readonly action?: DocAction
  readonly from?: number
  readonly source?: DocSource
  readonly into?: number
}

const listeners = new Set<(change: DocChange) => void>()

export function onDocChange(listener: (change: DocChange) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

type DocMoves = ReadonlyMap<string, string>
const movers = new Set<(folder: string, moves: DocMoves) => void>()

export function onDocMove(listener: (folder: string, moves: DocMoves) => void): () => void {
  movers.add(listener)
  return () => void movers.delete(listener)
}

const PERSON: DocAuthor = { kind: "person" }
const UNKNOWN: DocAuthor = { kind: "unknown" }

const sameAuthor = (a: DocAuthor, b: DocAuthor): boolean =>
  a.kind === b.kind && (a.kind !== "session" || (b.kind === "session" && a.taskId === b.taskId && a.tabId === b.tabId))
const sameName = (a: string, b: string): boolean => a.normalize("NFC") === b.normalize("NFC")
const has = (doc: DocRecord, id: number | undefined): boolean => doc.versions.some((v) => v.id === id)
const sameFile = (a: DocStat | undefined, b: DocStat): boolean =>
  a !== undefined && a.ino === b.ino && a.birth === b.birth
const unchanged = (seen: DocStat, stat: DocStat): boolean =>
  sameFile(seen, stat) &&
  seen.mtime === stat.mtime &&
  seen.size === stat.size &&
  seen.looked - seen.mtime >= STILL_WRITING_MS
const shown = ({ began: _began, tries: _tries, told: _told, ...version }: StoredVersion): DocVersion => version

function docsIn(folder: string, looked: number): Map<string, DocStat> | null {
  if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return null
  const found = new Map<string, DocStat>()
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue
    const stat = lstatSync(join(folder, entry.name), { throwIfNoEntry: false })
    if (!stat?.isFile()) continue
    try {
      docName(entry.name)
    } catch {
      continue
    }
    found.set(entry.name, { ino: stat.ino, birth: stat.birthtimeMs, mtime: stat.mtimeMs, size: stat.size, looked })
  }
  return found
}

const open = new Map<string, DocHistory>()

export class DocHistory {
  private readonly files: HistoryFiles
  private index: HistoryIndex | null = null

  constructor(
    readonly folder: string,
    private readonly now: () => number = Date.now,
    private readonly limits: HistoryLimits = HISTORY_LIMITS,
  ) {
    this.files = new HistoryFiles(folder)
  }

  static of(folder: string): DocHistory {
    const known = open.get(folder)
    if (known) return known
    const history = new DocHistory(folder)
    open.set(folder, history)
    return history
  }

  private get docs(): DocRecord[] {
    this.index ??= this.files.load()
    return this.index.docs
  }

  observe(doing?: Doing, options: { readonly waitForWriters?: boolean } = {}): void {
    const disk = docsIn(this.folder, this.now())
    if (!disk) {
      this.index = null
      return
    }
    const done: StoredVersion[] = []
    const moves = new Map<string, string>()
    let touched = false
    const claimed = new Set<DocRecord>()
    const first = this.docs.length === 0
    const busy = (stat: DocStat) => {
      const age = this.now() - stat.mtime
      return options.waitForWriters === true && age >= 0 && age < STILL_WRITING_MS
    }
    const doingTo = (name: string) => (doing?.names.includes(name.normalize("NFC")) ? doing : undefined)
    const note = (doc: DocRecord, name: string, stat: DocStat, seen: DocAction) => {
      claimed.add(doc)
      const moved = doc.name !== name
      const same = doc.seen !== undefined && unchanged(doc.seen, stat)
      if (same && !moved && !doc.gone) return
      if (!moved && !doc.gone && busy(stat)) return
      const text = this.look(name)
      if (!text) return
      const last = doc.versions.at(-1)
      const kept = doc.versions.filter((v) => v.rev !== null).at(-1)
      const mine = doingTo(name)
      touched = true
      if (last && kept?.rev === text.rev && !moved && !doc.gone) {
        doc.seen = stat
        return
      }
      if (!text.readOnly) this.files.keep(text.rev, text.text)
      const back = doc.gone && kept?.rev === text.rev
      const version = this.add(doc, {
        at: moved || back ? this.now() : stat.mtime,
        name,
        action: mine?.action ?? (doc.gone ? (back ? "restored" : "created") : seen),
        rev: text.rev,
        size: stat.size,
        mine,
        ...(text.readOnly ? { unsaved: true as const } : {}),
        ...(first && !mine && this.now() - stat.mtime > OLD_FILE_MS ? { settled: true as const } : {}),
      })
      if (last?.unsaved && version.unsaved && version.action === "edited" && last.action === "edited")
        doc.versions.splice(-2, 1)
      if (moved) moves.set(doc.name, name)
      doc.name = name
      doc.seen = stat
      if (doc.gone) {
        doc.gone = undefined
        if (version.action !== "restored") {
          doc.target = undefined
          doc.page = undefined
        }
      }
      done.push(version)
    }

    const live = this.docs.filter((doc) => !doc.gone)
    const fresh = new Map(disk)
    for (const doc of live) {
      const stat = disk.get(doc.name)
      if (!stat) continue
      fresh.delete(doc.name)
      note(doc, doc.name, stat, "edited")
    }
    if (![...fresh.values()].some(busy)) {
      for (const [name, stat] of fresh) {
        const missing = live.filter((doc) => !claimed.has(doc))
        const rev = missing.length > 0 && stat.size > 0 ? this.look(name)?.rev : undefined
        const from =
          missing.find((doc) => sameFile(doc.seen, stat)) ??
          missing.find((doc) => rev !== undefined && doc.versions.at(-1)?.rev === rev)
        if (from) {
          note(from, name, stat, "renamed")
          continue
        }
        const into = doingTo(name)?.into
        const gone = this.docs
          .filter((doc) => doc.gone && sameName(doc.name, name))
          .sort((a, b) => Number(has(b, into)) - Number(has(a, into)) || lastId(b) - lastId(a))[0]
        if (gone) {
          note(gone, name, stat, "created")
          continue
        }
        const doc: DocRecord = { name, versions: [] }
        note(doc, name, stat, "created")
        if (doc.versions.length > 0) this.docs.push(doc)
      }
      for (const doc of live) {
        if (claimed.has(doc)) continue
        const mine = doingTo(doc.name)
        done.push(this.add(doc, { at: this.now(), name: doc.name, action: "deleted", rev: null, size: 0, mine }))
        doc.gone = true
        doc.seen = undefined
        touched = true
      }
    }
    if (touched) this.save()
    if (moves.size > 0) for (const listener of movers) listener(this.folder, moves)
    for (const version of done) if (version.tries === undefined) this.settled(version.id)
  }

  private look(name: string): DiskText | null {
    try {
      return readTextFile(this.folder, name)
    } catch (err) {
      logDaemonInfo("doc-history", `cannot read ${join(this.folder, name)}: ${String(err)}`)
      return null
    }
  }

  private add(
    doc: DocRecord,
    seen: Pick<StoredVersion, "name" | "action" | "rev" | "size" | "unsaved"> & {
      at: number
      mine: Doing | undefined
      settled?: true
    },
  ): StoredVersion {
    const { mine, at, settled, ...rest } = seen
    const last = Date.parse(doc.versions.at(-1)?.at ?? "") || 0
    const index = this.index as HistoryIndex
    const version: StoredVersion = {
      ...rest,
      id: index.nextId++,
      at: new Date(Math.max(last, Math.min(at, this.now()))).toISOString(),
      by: mine ? PERSON : UNKNOWN,
      ...(mine || settled ? {} : { tries: 0 }),
      ...(mine?.from !== undefined ? { from: mine.from } : {}),
      ...(mine?.source ? { source: mine.source } : {}),
    }
    doc.versions.push(version)
    return version
  }

  private save(): void {
    if (!this.index) return
    const freed = pruneIndex(this.index, this.limits)
    this.files.save(this.index)
    this.files.drop(freed)
  }

  private settled(id: number): void {
    const doc = this.docs.find((d) => has(d, id))
    const at = doc?.versions.findIndex((v) => v.id === id) ?? -1
    const version = doc?.versions[at]
    if (!doc || !version) return
    const previous = doc.versions[at - 1]
    if (previous && this.mergeable(previous, version)) {
      const began = previous.began ?? previous.at
      doc.versions.splice(at - 1, 2, { ...version, began })
      this.save()
      this.dropUnused(previous)
    }
    const change: DocChange = {
      folder: this.folder,
      name: version.name,
      from: previous?.id ?? null,
      to: version.id,
      by: version.by,
      action: version.action,
    }
    for (const listener of listeners) listener(change)
  }

  private mergeable(previous: StoredVersion, version: StoredVersion): boolean {
    const time = Date.parse(version.at)
    return (
      previous.action === "edited" &&
      version.action === "edited" &&
      previous.tries === undefined &&
      !previous.told &&
      !previous.unsaved &&
      !version.unsaved &&
      version.by.kind !== "unknown" &&
      sameAuthor(previous.by, version.by) &&
      time - Date.parse(previous.at) < MERGE_GAP_MS &&
      time - Date.parse(previous.began ?? previous.at) < MERGE_SPAN_MS
    )
  }

  private dropUnused({ rev }: StoredVersion): void {
    if (rev !== null && !this.docs.some((doc) => doc.versions.some((v) => v.rev === rev))) this.files.drop([rev])
  }

  unsettled(): OpenVersion[] {
    return this.docs.flatMap((doc) =>
      doc.versions.flatMap((version, i) => {
        if (version.tries === undefined) return []
        const previous = doc.versions
          .slice(0, i)
          .filter((v) => v.rev !== null)
          .at(-1)
        return [
          {
            version: shown(version),
            previous: doc.versions[i - 1] ?? null,
            before: (previous && this.textAt(previous)) ?? "",
            after: this.textAt(version) ?? "",
          },
        ]
      }),
    )
  }

  settle(id: number, by: DocAuthor): void {
    for (const doc of this.docs) {
      const at = doc.versions.findIndex((v) => v.id === id)
      const version = doc.versions[at]
      if (version?.tries === undefined) continue
      const tries = version.tries + 1
      const over = by.kind !== "unknown" || tries >= AUTHOR_TRIES
      doc.versions[at] = { ...version, by, tries: over ? undefined : tries }
      if (!over) return
      this.save()
      this.settled(id)
      return
    }
  }

  told(name: string, id?: number): number | undefined {
    const doc = this.docs.find((d) => (id === undefined ? !d.gone && sameName(d.name, name) : has(d, id)))
    const at = id === undefined ? (doc?.versions.length ?? 0) - 1 : (doc?.versions.findIndex((v) => v.id === id) ?? -1)
    const version = doc?.versions[at]
    if (doc && version && !version.told) {
      doc.versions[at] = { ...version, told: true }
      this.save()
    }
    return version?.id
  }

  list(): ListedHistory[] {
    return [...this.docs]
      .sort((a, b) => lastId(b) - lastId(a))
      .map((doc) => ({
        name: doc.name,
        deleted: doc.gone === true,
        was: [...new Set(doc.versions.map((v) => v.name))].filter((name) => name !== doc.name),
        latest: shown(doc.versions.at(-1) as StoredVersion),
        text: doc.versions.filter((v) => v.rev !== null && !v.unsaved).at(-1)?.id ?? null,
      }))
  }

  private record(name: string, id?: number): DocRecord {
    const named = this.docs.filter((doc) => sameName(doc.name, name)).sort((a, b) => lastId(b) - lastId(a))
    const found =
      id === undefined
        ? (named.find((doc) => !doc.gone) ?? named[0])
        : (this.docs.find((doc) => has(doc, id)) ?? named.find((doc) => !doc.gone) ?? named[0])
    if (!found) throw new TextFileError("DOC_NOT_FOUND", `no history of a document named ${name}`)
    return found
  }

  kept(name: string): Pick<DocRecord, "target" | "page"> {
    const { target, page } = this.record(name)
    return { target, page }
  }

  keep(name: string, facts: Pick<DocRecord, "target" | "page">): void {
    Object.assign(this.record(name), facts)
    this.save()
  }

  versions(name: string, id?: number): DocVersions {
    const doc = this.record(name, id)
    return { name: doc.name, deleted: doc.gone === true, versions: doc.versions.map(shown).reverse() }
  }

  private textAt(version: DocVersion): string | null {
    return version.rev === null || version.unsaved ? null : this.files.read(version.rev)
  }

  private savedText(version: DocVersion): string {
    if (version.rev === null) return ""
    const text = this.textAt(version)
    if (text === null) throw new TextFileError("DOC_VERSION_GONE", `the text of version ${version.id} was not kept`)
    return text
  }

  text(name: string, id: number): { version: DocVersion; text: string } {
    const version = this.record(name, id).versions.find((v) => v.id === id)
    if (!version) throw new TextFileError("DOC_VERSION_GONE", `version ${id} is no longer kept`)
    return { version: shown(version), text: this.savedText(version) }
  }

  private between(name: string, from?: number | null, to?: number) {
    const { versions } = this.record(name, to ?? from ?? undefined)
    const last = to === undefined ? versions.at(-1) : versions.filter((v) => v.id <= to).at(-1)
    if (!last) throw new TextFileError("DOC_VERSION_GONE", `version ${to} is no longer kept`)
    const first =
      from === null
        ? undefined
        : from === undefined
          ? versions[versions.indexOf(last) - 1]
          : versions.filter((v) => v.id <= from).at(-1)
    return { first, last, before: first ? this.savedText(first) : "", after: this.savedText(last) }
  }

  sections(name: string, from: number | null, to: number): DocSection[] {
    const { before, after } = this.between(name, from, to)
    return docSections(before, after)
  }

  changes(name: string, from?: number | null, to?: number): DocChanges {
    const { first, last, before, after } = this.between(name, from, to)
    return {
      from: first?.id ?? null,
      to: last.id,
      sections: docSections(before, after),
      patch: docPatch(last.name, before, after),
    }
  }

  restore(name: string, id: number, base: string | null): RestoredText {
    this.observe()
    const doc = this.record(name, id)
    const { version, text } = this.text(name, id)
    if (version.rev === null) throw new TextFileError("DOC_VERSION_GONE", `version ${id} is a removal: it has no text`)
    if (doc.gone && this.docs.some((other) => !other.gone && other.name === doc.name))
      throw new TextFileError("DOC_EXISTS", `a document named ${doc.name} already exists`)
    const replaced = doc.gone ? null : lastId(doc)
    const now = doc.gone ? null : readTextFile(this.folder, doc.name)
    const lost = now !== null && now.rev === base && this.files.read(now.rev) === null
    const trash = lost ? copyToTrash(this.folder, doc.name) : null
    let done = false
    try {
      const wrote = writeTextFile(this.folder, doc.name, text, doc.gone ? null : base, { overNotText: true })
      done = !("conflict" in wrote)
      if (!done) return { ...wrote, name: doc.name, replaced }
      this.observe({ names: [doc.name.normalize("NFC")], action: "restored", from: id, into: id })
      return { ...wrote, name: doc.name, ...(trash ? { replaced: null, trash } : { replaced }) }
    } finally {
      if (trash && !done) rmSync(trash, { force: true })
    }
  }
}
