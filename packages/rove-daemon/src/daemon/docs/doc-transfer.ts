import { execFile } from "node:child_process"
import { mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { promisify } from "node:util"
import { type DiskText, TextFileError, type TextWrite, readTextAt, readTextFile, writeTextAt } from "../../text-file.ts"
import type { DocExportPreview, DocSource, DocTarget } from "../contracts/doc-contracts.ts"
import { docPatch } from "./doc-diff.ts"

const GIT_MS = 5000
const execFileAsync = promisify(execFile)

const gitSays = (dir: string, args: readonly string[]): Promise<string> =>
  execFileAsync("git", ["-C", dir, ...args], { timeout: GIT_MS }).then(
    ({ stdout }) => stdout.trim(),
    () => "",
  )

export function pathFrom(worktree: string, asked: string): string {
  return resolve(worktree, asked === "~" || asked.startsWith("~/") ? join(homedir(), asked.slice(1)) : asked)
}

export function targetAt(worktree: string, path: string): DocTarget {
  const inside = relative(worktree, path)
  const within = inside !== "" && inside !== ".." && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)
  return { path, ...(within ? { inWorktree: inside } : {}) }
}

export const importName = (path: string): string => `${basename(path).replace(/(?!^)\.[^.]*$/, "")}.md`

function plainText(disk: DiskText | null, path: string): DiskText {
  if (!disk) throw new TextFileError("DOC_FILE_MISSING", `there is no file at ${path}`)
  if (disk.readOnly === "too-large") throw new TextFileError("TOO_LARGE", `${path} is over 4 MB`)
  if (disk.readOnly) throw new TextFileError("DOC_FILE_NOT_TEXT", `${path} is not UTF-8 text`)
  return disk
}

export async function readImport(worktree: string, asked: string): Promise<{ text: string; source: DocSource }> {
  const path = pathFrom(worktree, asked)
  const { text } = plainText(readTextAt(path), path)
  const dir = dirname(path)
  const [branch, commit] = await Promise.all([
    gitSays(dir, ["symbolic-ref", "--short", "-q", "HEAD"]),
    gitSays(dir, ["rev-parse", "--short", "HEAD"]),
  ])
  return { text, source: { path, ...(branch ? { branch } : {}), ...(commit ? { commit } : {}) } }
}

export function docText(folder: string, name: string, rev?: string): DiskText {
  const disk = readTextFile(folder, name)
  if (!disk) throw new TextFileError("DOC_NOT_FOUND", `no document named ${name}`)
  if (rev !== undefined && disk.rev !== rev)
    throw new TextFileError("DOC_CHANGED", `${name} changed since it was shown: look at it again`)
  return plainText(disk, name)
}

export function exportPreview(
  folder: string,
  name: string,
  worktree: string,
  { asked, target }: { asked?: string; target?: DocTarget },
): DocExportPreview {
  const usual = target?.inWorktree ? join(worktree, target.inWorktree) : (target?.path ?? join(worktree, name))
  const path = asked ? pathFrom(worktree, asked) : usual
  const doc = docText(folder, name)
  const there = readTextAt(path)
  if (there) plainText(there, path)
  return {
    path,
    rev: doc.rev,
    base: there?.rev ?? null,
    patch: there && there.rev !== doc.rev ? docPatch(basename(path), there.text, doc.text) : null,
  }
}

export function exportDoc(
  folder: string,
  name: string,
  { path, rev, base }: { path: string; rev: string; base: string | null },
): TextWrite {
  const { text } = docText(folder, name, rev)
  if (base === null) mkdirSync(dirname(path), { recursive: true })
  return writeTextAt(path, text, base)
}
