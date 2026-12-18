import { randomBytes } from "node:crypto"
import { closeSync, copyFileSync, mkdirSync, openSync, readSync, realpathSync, statSync } from "node:fs"
import { basename, extname, isAbsolute, join, relative, resolve } from "node:path"
import { promptAttachmentsDir } from "../env.ts"
import { GROUP_FILES, GROUP_TEXT_FILE_BYTES, type GroupFile } from "./group.ts"

export const FILE_KINDS: Record<string, GroupFile["kind"]> = {
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  pdf: "pdf",
}
export const SHARED_FILE_BYTES = 5 * 1024 * 1024

export function textLike(path: string, bytes: number): boolean {
  if (bytes > GROUP_TEXT_FILE_BYTES) return false
  const buf = Buffer.alloc(Math.min(bytes, 8192))
  const fd = openSync(path, "r")
  try {
    readSync(fd, buf, 0, buf.length, 0)
  } finally {
    closeSync(fd)
  }
  if (buf.includes(0)) return false
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf, { stream: true })
    return true
  } catch {
    return false
  }
}

export const fileKind = (path: string, bytes: number): GroupFile["kind"] =>
  FILE_KINDS[extname(path).slice(1).toLowerCase()] ?? (textLike(path, bytes) ? "text" : "file")

const within = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
}

const RULES = new Set(["AGENTS.md", "CLAUDE.md"])

export function shareFiles(given: readonly string[], folder: string): GroupFile[] {
  if (given.length > GROUP_FILES) throw new Error(`at most ${GROUP_FILES} files in one message`)
  const root = realpathSync(folder)
  const picked = given.map((raw) => {
    let path: string
    try {
      path = realpathSync(resolve(folder, raw))
    } catch {
      throw new Error(`no such file: ${raw}`)
    }
    const rel = relative(root, path)
    if (!within(root, path) || RULES.has(rel) || rel.split(/[\\/]/).some((part) => part.startsWith(".")))
      throw new Error(`${raw} is not something you made in this group's folder; save the file there first`)
    const stat = statSync(path)
    if (!stat.isFile()) throw new Error(`${raw} is not a file`)
    if (stat.size > SHARED_FILE_BYTES) throw new Error(`${raw} is over ${SHARED_FILE_BYTES / 1024 / 1024} MB`)
    return { path, bytes: stat.size }
  })
  const dir = promptAttachmentsDir()
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "")
  return picked.map(({ path, bytes }) => {
    const name = basename(path)
    const ext =
      extname(name)
        .slice(1)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "") || "bin"
    const stem = name
      .replace(/\.[^.]*$/, "")
      .replace(/[^\p{L}\p{N}_-]+/gu, "-")
      .slice(0, 60)
    const copy = join(dir, `attach-${stamp}-${randomBytes(4).toString("hex")}${stem ? `-${stem}` : ""}.${ext}`)
    copyFileSync(path, copy)
    return { name: name.slice(0, 100), path: copy, kind: fileKind(copy, bytes), bytes }
  })
}
