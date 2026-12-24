import { basename, dirname } from "node:path"
import { execHostForWorktreePath } from "../exec/resolve.ts"
import { t } from "../i18n"
import { type PatchNote, patchPath, readStub, stubLine, stubPatch } from "../lib/pure/diff-patch"
import { parseNumstatRows, unquoteGitPath } from "../lib/pure/git-parsers"
import {
  type WorktreeContentDeps,
  type WorktreeGitResult,
  readWorktreeFile,
  runWorktreeGit,
  worktreeFilePath,
  worktreeFileSize,
  worktreeFileSizes,
} from "./content"
import { filePath } from "./folder.ts"
import { COUNTED_FILE_MAX } from "./git-status.ts"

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

export type { PatchNote } from "../lib/pure/diff-patch"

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
    else {
      const stub = readStub(line)
      if (stub) return stub
    }
  }
  if (binary) return { kind: "binary" }
  if (renameFrom != null && renameTo != null) return { kind: "rename", from: renameFrom, to: renameTo }
  if (emptyChange) return { kind: "empty-file", change: emptyChange }
  if (from != null && to != null) return { kind: "mode", from, to }
  return null
}

export function unifiedDiffFiles(text: string): UnifiedDiffFile[] {
  const files: UnifiedDiffFile[] = []
  let current: { path: string; lines: string[]; rows: number; inHunk: boolean } | null = null
  const push = () => {
    if (!current) return
    const patch = `${current.lines.join("\n")}\n`
    const note = hunklessPatchNote(patch)
    files.push({ path: current.path, text: patch, lines: current.rows, ...(note ? { note } : {}) })
  }
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) {
      push()
      current = { path: patchPath(line, null) ?? line, lines: [line], rows: 0, inHunk: false }
      continue
    }
    if (!current) continue
    current.lines.push(line)
    if (line.startsWith("@@")) current.inHunk = true
    else if (!current.inHunk) current.path = patchPath(line, current.path) ?? current.path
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
    const paired = await runWorktreeGit(worktree, [
      ...SHOWN_BIG_FILE,
      "--literal-pathspecs",
      "diff",
      spec,
      "--",
      relPath,
      orig,
    ])
    if (paired.status !== 0 || paired.stdout.trim().length === 0) return null
    return { text: paired.stdout, origPath: orig }
  }
  return null
}

const UNTRACKED_DIFF_LIMIT = 200
const UNTRACKED_SPAWNS = 8
const COMBINED_BIG_FILE = ["-c", "core.bigFileThreshold=512k"]
const SHOWN_FILE_MAX_MB = 64
const SHOWN_BIG_FILE = ["-c", `core.bigFileThreshold=${SHOWN_FILE_MAX_MB}m`]
const UNTRACKED_TEXT_BUDGET = 1024 * 1024

function headerOnly(patch: string): string {
  const hunk = patch.search(/^@@/m)
  if (hunk < 0) return patch
  const head = patch.slice(0, hunk).replace(/^(---|\+\+\+) .*\n/gm, "")
  const added = patch.slice(hunk).match(/^\+/gm)?.length ?? 0
  return `${head}${stubLine({ kind: "large", added, deleted: 0 })}\n`
}

const BINARY_LINE = /^Binary files .*$/m

export type DiffArgs = (...extra: string[]) => string[]

async function nameLargeText(worktree: string, diffArgs: DiffArgs, text: string, env?: GitEnv): Promise<string> {
  if (!BINARY_LINE.test(text)) return text
  const res = await runWorktreeGit(worktree, [...SHOWN_BIG_FILE, ...diffArgs("--numstat", "-z")], { env })
  const counts = new Map(parseNumstatRows(res.stdout).map((row) => [row.path, row]))
  let path: string | null = null
  let inHunk = false
  return text
    .split("\n")
    .map((line) => {
      if (line.startsWith("diff --git ")) inHunk = false
      else if (line.startsWith("@@")) inHunk = true
      if (inHunk) return line
      path = patchPath(line, path)
      if (!line.startsWith("Binary files ")) return line
      const { added, deleted } = counts.get(path ?? "") ?? {}
      return added == null || deleted == null ? line : stubLine({ kind: "large", added, deleted })
    })
    .join("\n")
}

type GitEnv = Readonly<Record<string, string>>

export async function runDiff(
  worktree: string,
  relPath: string,
  diffArgs: DiffArgs,
  env?: GitEnv,
): Promise<WorktreeGitResult> {
  const combined = isCombinedPathspec(relPath)
  const res = await runWorktreeGit(worktree, [...(combined ? COMBINED_BIG_FILE : SHOWN_BIG_FILE), ...diffArgs()], {
    env,
  })
  if (!combined || res.status !== 0) return res
  return { ...res, stdout: await nameLargeText(worktree, diffArgs, res.stdout, env) }
}

const repoStub = (path: string): string | null =>
  path.endsWith("/") ? stubPatch(path.slice(0, -1), { kind: "repo" }) : null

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
  const all = listed.stdout.split("\0").filter(Boolean)
  const files = all.slice(0, UNTRACKED_DIFF_LIMIT)
  const rest = all.slice(UNTRACKED_DIFF_LIMIT)
  const sizes = await worktreeFileSizes(worktree, files)
  const patches: string[] = new Array(files.length).fill("")
  let next = 0
  const worker = async () => {
    while (next < files.length) {
      const i = next++
      const file = files[i] as string
      const stub = repoStub(file) ?? ((sizes[i] ?? 0) > COUNTED_FILE_MAX ? stubPatch(file, { kind: "unlisted" }) : null)
      if (stub) {
        patches[i] = stub
        continue
      }
      const diffArgs: DiffArgs = (...extra) => ["diff", ...extra, "--no-index", "--", "/dev/null", file]
      const added = await runWorktreeGit(worktree, [...COMBINED_BIG_FILE, ...diffArgs()])
      if (added.status === 0 || added.status === 1) patches[i] = await nameLargeText(worktree, diffArgs, added.stdout)
    }
  }
  await Promise.all(Array.from({ length: Math.min(UNTRACKED_SPAWNS, files.length) }, worker))
  let total = 0
  const shown = patches.map((patch) => {
    total += patch.length
    return total > UNTRACKED_TEXT_BUDGET ? headerOnly(patch) : patch
  })
  const listedOnly = rest.map((file) => repoStub(file) ?? stubPatch(file, { kind: "unlisted" }))
  return [...shown, ...listedOnly].join("")
}

async function isUnborn(worktree: string): Promise<boolean> {
  return (await runWorktreeGit(worktree, ["rev-parse", "--verify", "--quiet", "HEAD"])).status === 1
}

async function isSeparateRepo(worktree: string, relPath: string, deps: WorktreeContentDeps): Promise<boolean> {
  const args = ["--literal-pathspecs", "ls-files", "--stage", "-z", "--", relPath]
  const listed = await runWorktreeGit(worktree, args, deps)
  return listed.stdout.startsWith("160000 ")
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
  const combined = isCombinedPathspec(relPath)
  const diffArgs: DiffArgs = (...extra) => [
    "--literal-pathspecs",
    "diff",
    ...extra,
    ...(opts.ignoreWhitespace ? ["-w"] : []),
    spec,
    "--",
    relPath,
  ]
  const run = () => runDiff(worktree, relPath, diffArgs)
  let res = await run()
  if (res.status !== 0 && !range && (await isUnborn(worktree))) {
    spec = (await runWorktreeGit(worktree, ["hash-object", "-t", "tree", "/dev/null"])).stdout.trim()
    res = await run()
  }
  if (res.status !== 0 && (range || combined)) {
    const stderr = (res.stderr ?? "").trim()
    return { kind: "error", message: stderr || `git diff ${spec} exited with code ${res.status ?? -1}` }
  }
  let diff = res.status === 0 ? res.stdout : ""
  if ((!range || range.working) && combined) diff += await untrackedAdditions(worktree, relPath)
  let origPath: string | undefined
  if (diff.trim().length > 0) {
    if (!combined) {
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
  if (combined) return { kind: "empty" }
  return loadFileContent(worktree, relPath)
}

export function loadFileAt(worktree: string, path: string): Promise<PreviewData> {
  const full = filePath(worktree, path)
  return loadFileContent(dirname(full), basename(full), { execForPath: () => execHostForWorktreePath(worktree) })
}

export async function loadFileContent(
  worktree: string,
  relPath: string,
  deps: WorktreeContentDeps = {},
): Promise<PreviewData> {
  if (isImagePath(relPath)) {
    return { kind: "binary", image: true, sizeBytes: await worktreeFileSize(worktree, relPath, deps) }
  }
  const max = SHOWN_FILE_MAX_MB * 1024 * 1024
  let sizeBytes = await worktreeFileSize(worktree, relPath, deps)
  let text: string | null = null
  if ((sizeBytes ?? 0) <= max) {
    text = await readWorktreeFile(worktree, relPath, max, deps)
    if (text === null) sizeBytes = await worktreeFileSize(worktree, relPath, deps)
  }
  if (text === null && (sizeBytes ?? 0) > max) {
    const exec = (deps.execForPath ?? execHostForWorktreePath)(worktree)
    const head = await exec.run(["head", "-c", "8192", worktreeFilePath(worktree, relPath) ?? ""])
    if (looksBinaryText(head.stdout)) return { kind: "binary", image: false, sizeBytes }
    return { kind: "error", message: t("ops.preview.tooLarge", { path: relPath, max: SHOWN_FILE_MAX_MB }) }
  }
  if (text === null && (relPath.endsWith("/") || (await isSeparateRepo(worktree, relPath, deps))))
    return { kind: "patch-note", note: { kind: "repo" }, sizeBytes: null }
  if (text === null) return { kind: "error", message: t("ops.preview.readFailed", { path: relPath }) }
  if (looksBinaryText(text)) {
    return { kind: "binary", image: false, sizeBytes }
  }
  return { kind: "code", text }
}
