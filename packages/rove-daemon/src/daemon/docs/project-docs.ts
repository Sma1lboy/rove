import { createHash } from "node:crypto"
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
} from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { repoIdOf } from "../../repo-id.ts"
import { isUngrouped } from "../../task-scratch.ts"
import { type DiskText, TextFileError, type TextWrite, readTextFile, writeTextFile } from "../../text-file.ts"
import { writeTextAtomicSync } from "../infra/json-file.ts"

const NAME_MAX_BYTES = 200
const META = ".project.json"
const TRASH = ".trash"

export interface ProjectDoc {
  readonly name: string
  readonly path: string
  readonly size: number
  readonly modifiedAt: string
}

export interface DocProject {
  readonly repo: string
  readonly repoId?: string
}

interface ProjectMeta {
  readonly ids: readonly string[]
  readonly repos: readonly string[]
}

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === "ENOENT"
const byteOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const UNSAFE = /[/\\<>:"|?*\p{Cc}\p{Cf}]/u
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)\./i

export function docName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.normalize("NFC") : ""
  const bad =
    Buffer.byteLength(name) > NAME_MAX_BYTES ||
    UNSAFE.test(name) ||
    WINDOWS_DEVICE.test(name) ||
    name !== name.trim() ||
    !/^[^.].*\.md$/i.test(name)
  if (bad) throw new TextFileError("DOC_BAD_NAME", "a document is named like notes.md: no folders, and not too long")
  return name
}

const folderName = ({ repo, repoId }: DocProject): string => {
  const words = basename(repo)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
  return `${words || "project"}-${createHash("sha256")
    .update(repoId ?? repo)
    .digest("hex")
    .slice(0, 10)}`
}

export function docProject(task: { repo: string; kind?: string; noProject?: boolean }): DocProject {
  if (isUngrouped(task) || !task.repo) throw new TextFileError("DOC_NO_PROJECT", "this session belongs to no project")
  const repoId = repoIdOf(task.repo)
  return { repo: task.repo, ...(repoId ? { repoId } : {}) }
}

function isFolder(folder: string): boolean {
  try {
    if (lstatSync(folder).isDirectory()) return true
  } catch (err) {
    if (isMissing(err)) return false
    throw err
  }
  throw new TextFileError("DOC_UNSAFE", `${folder} is not a plain folder`)
}

function trashPath(folder: string, name: string): string {
  const trash = join(folder, TRASH, `${new Date().toISOString().replace(/[:.]/g, "-")} ${name}`)
  if (!isFolder(dirname(trash))) mkdirSync(dirname(trash), { mode: 0o700 })
  return trash
}

export function copyToTrash(folder: string, name: string): string {
  const trash = trashPath(folder, name)
  copyFileSync(join(folder, name), trash, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
  return trash
}

export class ProjectDocs {
  readonly root: string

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
    const own = join(this.root, folderName(project))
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

  private claim(project: DocProject): string {
    const folder = this.folder(project)
    if (!isFolder(folder)) mkdirSync(folder, { recursive: true, mode: 0o700 })
    const meta = this.meta(folder) ?? { ids: [], repos: [] }
    const ids = [...new Set([...meta.ids, ...(project.repoId ? [project.repoId] : [])])]
    const repos = [...new Set([...meta.repos, project.repo])]
    if (ids.length !== meta.ids.length || repos.length !== meta.repos.length)
      writeTextAtomicSync(join(folder, META), `${JSON.stringify({ ids, repos }, null, 2)}\n`, 0o600)
    return folder
  }

  list(project: DocProject): { dir: string; docs: ProjectDoc[] } {
    const dir = this.folder(project)
    if (!isFolder(dir)) return { dir, docs: [] }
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

  private require(folder: string, name: string): string {
    const path = join(folder, name)
    if (!isFolder(folder) || !lstatSync(path, { throwIfNoEntry: false })?.isFile())
      throw new TextFileError("DOC_NOT_FOUND", `no document named ${name}`)
    return path
  }

  read(
    project: DocProject,
    rawName: unknown,
    known?: string,
  ): (DiskText & { readonly path: string }) | { readonly unchanged: true } | null {
    const name = docName(rawName)
    const folder = this.folder(project)
    const disk = isFolder(folder) ? readTextFile(folder, name) : null
    if (!disk) return null
    return disk.rev === known ? { unchanged: true } : { ...disk, path: join(folder, name) }
  }

  write(project: DocProject, rawName: unknown, text: string, base: string | null, force = false): TextWrite {
    return writeTextFile(this.claim(project), docName(rawName), text, base, { force })
  }

  create(project: DocProject, rawName: unknown, text = ""): { name: string; path: string } {
    const name = docName(rawName)
    const folder = this.claim(project)
    const path = join(folder, name)
    if (lstatSync(path, { throwIfNoEntry: false }) || "conflict" in writeTextFile(folder, name, text, null))
      throw new TextFileError("DOC_EXISTS", `a document named ${name} already exists`)
    return { name, path }
  }

  rename(project: DocProject, rawFrom: unknown, rawTo: unknown): { name: string } {
    const from = docName(rawFrom)
    const to = docName(rawTo)
    const folder = this.folder(project)
    const source = this.require(folder, from)
    if (from === to) return { name: to }
    const target = join(folder, to)
    const taken = lstatSync(target, { throwIfNoEntry: false })
    if (taken && taken.ino !== lstatSync(source).ino)
      throw new TextFileError("DOC_EXISTS", `a document named ${to} already exists`)
    renameSync(source, target)
    return { name: to }
  }

  remove(project: DocProject, rawName: unknown): { trash: string } {
    const name = docName(rawName)
    const folder = this.folder(project)
    const path = this.require(folder, name)
    const trash = trashPath(folder, name)
    renameSync(path, trash)
    return { trash }
  }

  restore(project: DocProject, rawTrash: unknown): { name: string } {
    const kept = typeof rawTrash === "string" ? basename(rawTrash) : ""
    const name = docName(kept.slice(kept.indexOf(" ") + 1))
    const folder = this.folder(project)
    const bin = join(folder, TRASH)
    const trashed = this.require(bin, kept)
    if (lstatSync(join(folder, name), { throwIfNoEntry: false }))
      throw new TextFileError("DOC_EXISTS", `a document named ${name} already exists`)
    renameSync(trashed, join(folder, name))
    return { name }
  }
}

export function sharedDocsDir(repo: string | undefined): string | null {
  if (!repo) return null
  try {
    const dir = new ProjectDocs().folder(docProject({ repo }))
    return lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() ? dir : null
  } catch {
    return null
  }
}
