import { t } from "../i18n"
import { unquoteGitPath } from "../lib/pure/git-parsers"
import { readWorktreeFile, runWorktreeGit, worktreeFileSize } from "./content"

export function filetypeOf(relPath: string, firstLine?: string): string | undefined {
  const leaf = relPath.slice(relPath.lastIndexOf("/") + 1)
  const dot = leaf.lastIndexOf(".")
  if (dot <= 0) return firstLine === undefined ? undefined : shebangFiletype(firstLine)
  switch (leaf.slice(dot + 1).toLowerCase()) {
    case "ts":
    case "tsx":
    case "mts":
    case "cts":
      return "typescript"
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "javascript"
    case "md":
    case "markdown":
      return "markdown"
    case "zig":
      return "zig"
    default:
      return undefined
  }
}

const SHEBANG_INTERPRETERS: ReadonlyMap<string, string> = new Map([
  ["node", "javascript"],
  ["nodejs", "javascript"],
  ["bun", "typescript"],
  ["deno", "typescript"],
  ["tsx", "typescript"],
  ["ts-node", "typescript"],
])

function shebangFiletype(line: string): string | undefined {
  if (!line.startsWith("#!")) return undefined
  const words = line.slice(2).trim().split(/\s+/)
  const first = words[0] ?? ""
  let program = first.slice(first.lastIndexOf("/") + 1)
  if (program === "env") {
    let i = 1
    for (; i < words.length; i++) {
      const word = words[i] ?? ""
      if (word === "--") {
        i++
        break
      }
      if (["-u", "--unset", "-C", "--chdir", "-P", "-a", "--argv0"].includes(word)) {
        i++
        continue
      }
      if (!word.startsWith("-") && !word.includes("=")) break
    }
    const command = words[i] ?? ""
    program = command.slice(command.lastIndexOf("/") + 1)
  }
  return SHEBANG_INTERPRETERS.get(program)
}

export function patchFirstLine(patch: string): string | undefined {
  const lines = patch.split("\n")
  const at = lines.findIndex((l) => /^@@ -\d+(?:,\d+)? \+1(?:,\d+)? @@/.test(l))
  if (at < 0) return undefined
  const body = lines.slice(at + 1).find((l) => l.startsWith(" ") || l.startsWith("+"))
  return body?.slice(1)
}

export function contentFirstLine(text: string): string {
  const nl = text.indexOf("\n")
  return nl < 0 ? text : text.slice(0, nl)
}

export type PatchNote =
  | { readonly kind: "binary" }
  | { readonly kind: "mode"; readonly from: string; readonly to: string }
  | { readonly kind: "rename"; readonly from: string; readonly to: string }
  | { readonly kind: "empty-file"; readonly change: "added" | "deleted" }

export type PreviewData =
  | { readonly kind: "diff"; readonly text: string; readonly origPath?: string }
  | { readonly kind: "code"; readonly text: string }
  | { readonly kind: "binary"; readonly image: boolean; readonly sizeBytes: number | null }
  | { readonly kind: "patch-note"; readonly note: PatchNote; readonly sizeBytes: number | null }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "empty" }

export function isCombinedPathspec(relPath: string): boolean {
  return relPath === "." || relPath.endsWith("/")
}

export interface UnifiedDiffFile {
  readonly path: string
  readonly text: string
  readonly lines: number
  readonly note?: PatchNote
}

export function hunklessPatchNote(patch: string): PatchNote | null {
  if (/^@@/m.test(patch)) return null
  let binary = false
  let from: string | undefined
  let to: string | undefined
  let renameFrom: string | undefined
  let renameTo: string | undefined
  let emptyChange: "added" | "deleted" | undefined
  for (const line of patch.split("\n")) {
    if (line.startsWith("old mode ")) from = line.slice("old mode ".length).trim()
    else if (line.startsWith("new mode ")) to = line.slice("new mode ".length).trim()
    else if (line.startsWith("rename from ")) renameFrom = unquoteGitPath(line.slice(12))
    else if (line.startsWith("rename to ")) renameTo = unquoteGitPath(line.slice(10))
    else if (line.startsWith("new file mode ")) emptyChange = "added"
    else if (line.startsWith("deleted file mode ")) emptyChange = "deleted"
    else if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) binary = true
  }
  if (binary) return { kind: "binary" }
  if (renameFrom != null && renameTo != null) return { kind: "rename", from: renameFrom, to: renameTo }
  if (emptyChange) return { kind: "empty-file", change: emptyChange }
  if (from != null && to != null) return { kind: "mode", from, to }
  return null
}

function sidePath(field: string): string | null {
  const raw = field.replace(/\t[\s\S]*$/, "")
  if (raw === "/dev/null") return null
  const path = unquoteGitPath(raw)
  return path.startsWith("a/") || path.startsWith("b/") ? path.slice(2) : path
}

function headerPath(header: string): string {
  if (header.startsWith('"')) return sidePath(unquoteGitPath(header)) ?? header
  for (let i = header.indexOf(" b/"); i >= 0; i = header.indexOf(" b/", i + 1)) {
    const a = sidePath(header.slice(0, i))
    const b = sidePath(header.slice(i + 1))
    if (a != null && a === b) return b
  }
  const last = header.lastIndexOf(" b/")
  return (last >= 0 ? sidePath(header.slice(last + 1)) : null) ?? header
}

export function unifiedDiffFiles(text: string): UnifiedDiffFile[] {
  const files: UnifiedDiffFile[] = []
  let current: { path: string; lines: string[]; rows: number; plus?: string; minus?: string } | null = null
  const push = () => {
    if (!current) return
    const patch = `${current.lines.join("\n")}\n`
    const path = current.plus ?? current.minus ?? current.path
    const note = hunklessPatchNote(patch)
    files.push({ path, text: patch, lines: current.rows, ...(note ? { note } : {}) })
  }
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      push()
      current = { path: headerPath(line.slice("diff --git ".length)), lines: [line], rows: 0 }
      continue
    }
    if (!current) continue
    current.lines.push(line)
    if (line.startsWith("rename to ")) current.path = unquoteGitPath(line.slice(10))
    else if (line.startsWith("copy to ")) current.path = unquoteGitPath(line.slice(8))
    else if (line.startsWith("+++ ")) current.plus = sidePath(line.slice(4)) ?? undefined
    else if (line.startsWith("--- ")) current.minus = sidePath(line.slice(4)) ?? undefined
    else if (/^[ +-]/.test(line)) current.rows += 1
  }
  push()
  return files
}

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tif", "tiff", "avif", "heic"])

export function isImagePath(relPath: string): boolean {
  return IMAGE_EXTS.has(relPath.slice(relPath.lastIndexOf(".") + 1).toLowerCase())
}

export function looksBinaryText(text: string): boolean {
  return text.slice(0, 8192).includes("\u0000")
}

async function pairRename(
  worktree: string,
  spec: string,
  relPath: string,
): Promise<{ text: string; origPath: string } | null> {
  const listed = await runWorktreeGit(worktree, ["diff", spec, "--name-status", "--find-renames", "-z"])
  if (listed.status !== 0) return null
  const fields = listed.stdout.split("\u0000")
  for (let i = 0; i < fields.length; i += 1) {
    const code = fields[i]
    if (code == null || !/^[RC]\d*$/.test(code)) continue
    const orig = fields[i + 1]
    const neu = fields[i + 2]
    i += 2
    if (orig == null || neu !== relPath) continue
    const paired = await runWorktreeGit(worktree, ["--literal-pathspecs", "diff", spec, "--", relPath, orig])
    if (paired.status !== 0 || paired.stdout.trim().length === 0) return null
    return { text: paired.stdout, origPath: orig }
  }
  return null
}

const UNTRACKED_DIFF_LIMIT = 200
const UNTRACKED_SPAWNS = 8
const COMBINED_BIG_FILE = ["-c", "core.bigFileThreshold=512k"]
const UNTRACKED_TEXT_BUDGET = 1024 * 1024

function headerOnly(patch: string): string {
  const out: string[] = []
  for (const line of patch.split("\n")) {
    if (line.startsWith("--- ")) continue
    if (line.startsWith("+++ ")) return `${out.join("\n")}\nBinary files /dev/null and ${line.slice(4)} differ\n`
    out.push(line)
  }
  return patch
}

async function untrackedAdditions(worktree: string, relPath: string): Promise<string> {
  const listed = await runWorktreeGit(worktree, [
    "--literal-pathspecs",
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    relPath,
  ])
  if (listed.status !== 0) return ""
  const files = listed.stdout.split("\0").filter(Boolean).slice(0, UNTRACKED_DIFF_LIMIT)
  const patches: string[] = new Array(files.length).fill("")
  let next = 0
  const worker = async () => {
    while (next < files.length) {
      const i = next++
      const file = files[i] as string
      const added = await runWorktreeGit(worktree, [
        ...COMBINED_BIG_FILE,
        "diff",
        "--no-index",
        "--",
        "/dev/null",
        file,
      ])
      if (added.status === 0 || added.status === 1) patches[i] = added.stdout
    }
  }
  await Promise.all(Array.from({ length: Math.min(UNTRACKED_SPAWNS, files.length) }, worker))
  let total = 0
  return patches
    .map((patch) => {
      total += patch.length
      return total > UNTRACKED_TEXT_BUDGET ? headerOnly(patch) : patch
    })
    .join("")
}

export async function loadPreviewData(
  worktree: string,
  relPath: string,
  range?: { base: string; working?: boolean },
  opts: { ignoreWhitespace?: boolean } = {},
): Promise<PreviewData> {
  if (isImagePath(relPath)) {
    return { kind: "binary", image: true, sizeBytes: await worktreeFileSize(worktree, relPath) }
  }
  let spec = range ? `${range.base}...HEAD` : "HEAD"
  if (range?.working) {
    const mergeBase = await runWorktreeGit(worktree, ["merge-base", range.base, "HEAD"])
    const sha = mergeBase.status === 0 ? mergeBase.stdout.trim() : ""
    if (!sha) {
      const stderr = (mergeBase.stderr ?? "").trim()
      return { kind: "error", message: stderr || `no merge-base between ${range.base} and HEAD` }
    }
    spec = sha
  }
  const res = await runWorktreeGit(worktree, [
    ...(isCombinedPathspec(relPath) ? COMBINED_BIG_FILE : []),
    "--literal-pathspecs",
    "diff",
    ...(opts.ignoreWhitespace ? ["-w"] : []),
    spec,
    "--",
    relPath,
  ])
  if (res.status !== 0 && (range || isCombinedPathspec(relPath))) {
    const stderr = (res.stderr ?? "").trim()
    return { kind: "error", message: stderr || `git diff ${spec} exited with code ${res.status ?? -1}` }
  }
  let diff = res.status === 0 ? res.stdout : ""
  if ((!range || range.working) && isCombinedPathspec(relPath)) diff += await untrackedAdditions(worktree, relPath)
  let origPath: string | undefined
  if (diff.trim().length > 0) {
    if (!isCombinedPathspec(relPath)) {
      if (/^new file mode /m.test(diff)) {
        const paired = await pairRename(worktree, spec, relPath)
        if (paired) {
          diff = paired.text
          origPath = paired.origPath
        }
      }
      const note = hunklessPatchNote(diff)
      if (note) return { kind: "patch-note", note, sizeBytes: await worktreeFileSize(worktree, relPath) }
    }
    return { kind: "diff", text: diff, ...(origPath ? { origPath } : {}) }
  }
  if (isCombinedPathspec(relPath)) return { kind: "empty" }
  return loadFileContent(worktree, relPath)
}

export async function loadFileContent(worktree: string, relPath: string): Promise<PreviewData> {
  if (isImagePath(relPath)) {
    return { kind: "binary", image: true, sizeBytes: await worktreeFileSize(worktree, relPath) }
  }
  const text = await readWorktreeFile(worktree, relPath)
  if (text === null) return { kind: "error", message: t("ops.preview.readFailed", { path: relPath }) }
  if (looksBinaryText(text)) {
    return { kind: "binary", image: false, sizeBytes: await worktreeFileSize(worktree, relPath) }
  }
  return { kind: "code", text }
}
