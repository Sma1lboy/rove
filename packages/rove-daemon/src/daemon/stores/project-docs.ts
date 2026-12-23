import { createHash, randomUUID } from "node:crypto"
import {
  constants,
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { repoIdOf } from "../../repo-id.ts"
import { isUngrouped } from "../../task-scratch.ts"
import { writeTextAtomicSync } from "../infra/json-file.ts"

export const DOC_MAX_BYTES = 1024 * 1024
const NAME_MAX = 120
const META = ".project.json"
const TRASH = ".trash"

export class DocError extends Error {
  constructor(code: string, message: string) {
    super(message)
    this.name = code
  }
}

export interface ProjectDoc {
  readonly name: string
  readonly path: string
  readonly size: number
  readonly modifiedAt: string
}

export interface DocText {
  readonly text: string
  readonly hash: string
}

export type DocSave =
  | { readonly saved: true; readonly hash: string }
  | { readonly saved: false; readonly disk: DocText | null }

interface DocProject {
  readonly repo: string
  readonly repoId?: string
}

interface ProjectMeta {
  readonly ids: readonly string[]
  readonly repos: readonly string[]
}

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === "ENOENT"
const hashOf = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex")
const byteOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const UNSAFE = /[/\\<>:"|?*\p{Cc}\p{Cf}]/u
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)\./i

export function docName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.normalize("NFC") : ""
  const bad =
    name.length > NAME_MAX ||
    UNSAFE.test(name) ||
    WINDOWS_DEVICE.test(name) ||
    name !== name.trim() ||
    !/^[^.].*\.md$/i.test(name)
  if (bad) throw new DocError("DOC_BAD_NAME", "a document is named like notes.md: no folders, at most 120 characters")
  return name
}

function encode(text: unknown): Buffer {
  if (typeof text !== "string") throw new DocError("BAD_ARGS", "text must be a string")
  const bytes = Buffer.from(text, "utf8")
  if (bytes.length > DOC_MAX_BYTES) throw new DocError("DOC_TOO_LARGE", "a document is at most 1 MB")
  return bytes
}

const folderName = (key: string): string => {
  const words = basename(key)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
  return `${words || "project"}-${createHash("sha256").update(key).digest("hex").slice(0, 10)}`
}

export function docProject(task: { repo: string; kind?: string; noProject?: boolean }): DocProject {
  if (isUngrouped(task) || !task.repo) throw new DocError("DOC_NO_PROJECT", "this session belongs to no project")
  const repoId = repoIdOf(task.repo)
  return { repo: task.repo, ...(repoId ? { repoId } : {}) }
}

export class ProjectDocs {
  private readonly root: string

  constructor(homeDir = readRoveHomeDirEnv() ?? homedir()) {
    this.root = join(homeDir, ROVE_STATE_DIR_BASENAME, "docs")
  }

  private meta(folder: string): ProjectMeta | null {
    try {
      const raw = JSON.parse(readFileSync(join(folder, META), "utf8")) as Partial<ProjectMeta>
      return Array.isArray(raw.ids) && Array.isArray(raw.repos) ? { ids: raw.ids, repos: raw.repos } : null
    } catch {
      return null
    }
  }

  folder(project: DocProject): string {
    const own = join(this.root, folderName(project.repoId ?? project.repo))
    if (existsSync(own)) return own
    let names: string[]
    try {
      names = readdirSync(this.root).sort(byteOrder)
    } catch (err) {
      if (isMissing(err)) return own
      throw err
    }
    const known = names.flatMap((name) => {
      const meta = this.meta(join(this.root, name))
      return meta ? [{ path: join(this.root, name), meta }] : []
    })
    const before =
      known.find(({ meta }) => project.repoId !== undefined && meta.ids.includes(project.repoId)) ??
      known.find(({ meta }) => meta.repos.includes(project.repo))
    return before?.path ?? own
  }

  private isFolder(folder: string): boolean {
    try {
      if (lstatSync(folder).isDirectory()) return true
    } catch (err) {
      if (isMissing(err)) return false
      throw err
    }
    throw new DocError("DOC_UNSAFE", `${folder} is not a plain folder`)
  }

  private claim(project: DocProject): string {
    const folder = this.folder(project)
    if (!this.isFolder(folder)) mkdirSync(folder, { recursive: true, mode: 0o700 })
    const meta = this.meta(folder) ?? { ids: [], repos: [] }
    const ids = [...new Set([...meta.ids, ...(project.repoId ? [project.repoId] : [])])]
    const repos = [...new Set([...meta.repos, project.repo])]
    if (ids.length !== meta.ids.length || repos.length !== meta.repos.length)
      writeTextAtomicSync(join(folder, META), `${JSON.stringify({ ids, repos }, null, 2)}\n`, 0o600)
    return folder
  }

  list(project: DocProject): { dir: string; docs: ProjectDoc[] } {
    const dir = this.folder(project)
    if (!this.isFolder(dir)) return { dir, docs: [] }
    this.claim(project)
    const docs = readdirSync(dir, { withFileTypes: true }).flatMap((entry): ProjectDoc[] => {
      if (!entry.isFile()) return []
      try {
        docName(entry.name)
        const path = join(dir, entry.name)
        const { size, mtime } = statSync(path)
        return [{ name: entry.name, path, size, modifiedAt: mtime.toISOString() }]
      } catch {
        return []
      }
    })
    return { dir, docs: docs.sort((a, b) => byteOrder(b.modifiedAt, a.modifiedAt) || byteOrder(a.name, b.name)) }
  }

  private bytes(folder: string, name: string): Buffer | null {
    if (!this.isFolder(folder)) return null
    const path = join(folder, name)
    let fd: number
    try {
      if (!lstatSync(path).isFile()) throw new DocError("DOC_UNSAFE", `${name} is a link or not a file`)
      fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    } catch (err) {
      if (isMissing(err)) return null
      throw err
    }
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile()) throw new DocError("DOC_UNSAFE", `${name} is a link or not a file`)
      if (stat.size > DOC_MAX_BYTES) throw new DocError("DOC_TOO_LARGE", "a document is at most 1 MB")
      return readFileSync(fd)
    } finally {
      closeSync(fd)
    }
  }

  private text(folder: string, name: string): DocText | null {
    const bytes = this.bytes(folder, name)
    if (!bytes) return null
    try {
      return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), hash: hashOf(bytes) }
    } catch {
      throw new DocError("DOC_NOT_TEXT", `${name} is not UTF-8 text`)
    }
  }

  read(project: DocProject, rawName: unknown, known?: string): (DocText & { path: string }) | { unchanged: true } {
    const name = docName(rawName)
    const folder = this.folder(project)
    const doc = this.text(folder, name)
    if (!doc) throw new DocError("DOC_NOT_FOUND", `no document named ${name}`)
    return doc.hash === known ? { unchanged: true } : { ...doc, path: join(folder, name) }
  }

  write(project: DocProject, rawName: unknown, text: unknown, base: string | null): DocSave {
    const name = docName(rawName)
    const next = encode(text)
    const hash = hashOf(next)
    const folder = this.claim(project)
    const path = join(folder, name)
    const tmp = join(folder, `.${randomUUID()}.tmp`)
    try {
      writeFileSync(tmp, next, { flag: "wx", mode: 0o600 })
      const disk = this.text(folder, name)
      if (disk?.hash === hash) return { saved: true, hash }
      if ((disk?.hash ?? null) !== base) return { saved: false, disk }
      renameSync(tmp, path)
      return { saved: true, hash }
    } finally {
      rmSync(tmp, { force: true })
    }
  }

  create(project: DocProject, rawName: unknown, text: unknown = ""): ProjectDoc {
    const name = docName(rawName)
    const bytes = encode(text)
    const path = join(this.claim(project), name)
    try {
      writeFileSync(path, bytes, { flag: "wx", mode: 0o600 })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST")
        throw new DocError("DOC_EXISTS", `a document named ${name} already exists`)
      throw err
    }
    return { name, path, size: bytes.length, modifiedAt: statSync(path).mtime.toISOString() }
  }

  rename(project: DocProject, rawFrom: unknown, rawTo: unknown): { name: string } {
    const from = docName(rawFrom)
    const to = docName(rawTo)
    const folder = this.folder(project)
    if (!this.bytes(folder, from)) throw new DocError("DOC_NOT_FOUND", `no document named ${from}`)
    if (from === to) return { name: to }
    const source = join(folder, from)
    const target = join(folder, to)
    const taken = lstatSync(target, { throwIfNoEntry: false })
    if (taken && taken.ino !== lstatSync(source).ino)
      throw new DocError("DOC_EXISTS", `a document named ${to} already exists`)
    renameSync(source, target)
    return { name: to }
  }

  remove(project: DocProject, rawName: unknown): { trash: string } {
    const name = docName(rawName)
    const folder = this.folder(project)
    if (!this.bytes(folder, name)) throw new DocError("DOC_NOT_FOUND", `no document named ${name}`)
    const trash = join(folder, TRASH, `${new Date().toISOString().replace(/[:.]/g, "-")} ${name}`)
    if (!this.isFolder(dirname(trash))) mkdirSync(dirname(trash), { mode: 0o700 })
    renameSync(join(folder, name), trash)
    return { trash }
  }

  restore(project: DocProject, rawTrash: unknown): { name: string } {
    const kept = typeof rawTrash === "string" ? basename(rawTrash) : ""
    const name = docName(kept.slice(kept.indexOf(" ") + 1))
    const folder = this.folder(project)
    const bin = join(folder, TRASH)
    if (!this.isFolder(bin) || !lstatSync(join(bin, kept), { throwIfNoEntry: false })?.isFile())
      throw new DocError("DOC_NOT_FOUND", `${name} is no longer in the trash`)
    if (lstatSync(join(folder, name), { throwIfNoEntry: false }))
      throw new DocError("DOC_EXISTS", `a document named ${name} already exists`)
    renameSync(join(bin, kept), join(folder, name))
    return { name }
  }
}
