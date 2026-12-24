import { readOnlyGitProcessEnv } from "@sma1lboy/rove-core/lib/node/process/git-env.ts"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"
import {
  AUTO_EDITOR_CANDIDATES,
  EDITOR_CUSTOM_KEY,
  EDITOR_KIND_KEY,
  type EditorKind,
  normalizeEditorKind,
} from "@sma1lboy/rove-core/lib/pure/editor-prefs.ts"
import { quoteShellArg as shellQuote } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { getPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { pathSyntax, pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"

const FILE_PLACEHOLDER = "{file}"
const LINE_PLACEHOLDER = "{line}"

const PLUS_LINE_EDITORS = new Set(["vi", "vim", "nvim", "nano", "emacs", "emacsclient", "micro", "kak", "mg", "joe"])
const SUFFIX_LINE_EDITORS = new Set(["hx", "helix"])

export interface EditorCommand {
  readonly bin: string
  readonly command: string
  readonly atLine?: boolean
}

function firstToken(cmd: string): string {
  return cmd.trim().split(/\s+/)[0] ?? ""
}

export function buildEditorCommand(
  kind: EditorKind,
  customCommand: string,
  absPath: string,
  envEditor?: string,
  line?: number,
): EditorCommand | null {
  if (kind === "vim" || kind === "nvim" || kind === "nano" || kind === "emacs") {
    return plainEditorCommand(kind, absPath, line)
  }

  const tmpl = (customCommand.trim() || (envEditor ?? "").trim()).trim()
  if (!tmpl) return null
  const bin = firstToken(tmpl)
  if (!bin) return null
  const hasLine = tmpl.includes(LINE_PLACEHOLDER)
  const autoPlusLine = !hasLine && line !== undefined && PLUS_LINE_EDITORS.has(bin.split("/").pop() ?? bin)
  const target = hasLine || autoPlusLine ? { arg: shellQuote(absPath), atLine: true } : fileArg(bin, absPath, line)
  const withOption = autoPlusLine ? `${bin} +${line}${tmpl.slice(bin.length)}` : tmpl
  const withLine = withOption.split(LINE_PLACEHOLDER).join(String(line ?? 1))
  const command = withLine.includes(FILE_PLACEHOLDER)
    ? withLine.split(FILE_PLACEHOLDER).join(target.arg)
    : `${withLine} ${target.arg}`
  return line === undefined ? { bin, command } : { bin, command, atLine: target.atLine }
}

function plainEditorCommand(bin: string, absPath: string, line?: number): EditorCommand {
  const target = fileArg(bin, absPath, line)
  const command = `${bin} ${target.arg}`
  return line === undefined ? { bin, command } : { bin, command, atLine: target.atLine }
}

function fileArg(bin: string, absPath: string, line?: number): { arg: string; atLine: boolean } {
  const file = shellQuote(absPath)
  if (line === undefined) return { arg: file, atLine: false }
  const name = bin.split("/").pop() ?? bin
  if (PLUS_LINE_EDITORS.has(name)) return { arg: `+${line} ${file}`, atLine: true }
  if (SUFFIX_LINE_EDITORS.has(name)) return { arg: `${file}:${line}`, atLine: true }
  return { arg: file, atLine: false }
}

export function buildNvimDiffCommand(bin: string, absPath: string, relPath: string): string {
  const file = shellQuote(absPath)
  const head = shellQuote(`HEAD:./${relPath}`)
  return [
    "f=$(mktemp 2>/dev/null)",
    `if [ -n "$f" ] && git show ${head} > "$f" 2>/dev/null; then`,
    `  ${bin} -d "$f" ${file} -c 'setlocal nomodifiable' -c 'wincmd l'; r=$?`,
    "else",
    `  ${bin} ${file}; r=$?`,
    "fi",
    'rm -f "$f" 2>/dev/null; exit $r',
  ].join("\n")
}

export function relativeToWorktree(worktree: string, absPath: string): string | null {
  return pathWithin(worktree, absPath) || null
}

export async function resolveEditorCommand(absPath: string, line?: number): Promise<EditorCommand | null> {
  const kind = normalizeEditorKind(getPersistedString(EDITOR_KIND_KEY))
  const custom = getPersistedString(EDITOR_CUSTOM_KEY) ?? ""
  const env = (process.env.VISUAL ?? process.env.EDITOR ?? "").trim()
  if (kind !== "auto") return buildEditorCommand(kind, custom, absPath, env, line)
  if (env) return buildEditorCommand("custom", "", absPath, env, line)
  for (const bin of AUTO_EDITOR_CANDIDATES) {
    if (await binaryAvailable(bin)) return plainEditorCommand(bin, absPath, line)
  }
  return null
}

export async function binaryAvailable(bin: string): Promise<boolean> {
  try {
    const proc = Bun.spawn(["sh", "-c", `command -v ${shellQuote(bin)} >/dev/null 2>&1`], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    })
    return (await proc.exited) === 0
  } catch {
    return false
  }
}

export async function fileHasDiff(worktree: string, relPath: string): Promise<boolean> {
  try {
    recordSpawn("tui.fileHasDiff", ["git", "diff", "--quiet", "HEAD", "--", relPath], worktree)
    const proc = Bun.spawn(["git", "diff", "--quiet", "HEAD", "--", relPath], {
      cwd: worktree,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      env: readOnlyGitProcessEnv(),
    })
    return (await proc.exited) === 1
  } catch {
    return false
  }
}

export async function resolveEditorLaunch(
  worktree: string,
  absPath: string,
  line?: number,
): Promise<{ command: string; label: string; atLine?: boolean } | null> {
  const resolved = await resolveEditorCommand(absPath, line)
  if (!resolved) return null
  if (!(await binaryAvailable(resolved.bin))) return null
  const command = await maybeDiffCommand(resolved, worktree, absPath)
  const label = editorWindowLabel(absPath)
  return resolved.atLine === undefined ? { command, label } : { command, label, atLine: resolved.atLine }
}

async function maybeDiffCommand(resolved: EditorCommand, worktree: string, absPath: string): Promise<string> {
  const { bin, command } = resolved
  if (bin !== "nvim" && bin !== "vim") return command
  if (command !== `${bin} ${shellQuote(absPath)}`) return command
  const rel = relativeToWorktree(worktree, absPath)
  if (!rel) return command
  if (!(await fileHasDiff(worktree, rel))) return command
  return buildNvimDiffCommand(bin, absPath, rel)
}

export function editorWindowLabel(absPath: string): string {
  const base = pathSyntax(absPath).basename(absPath).trim()
  return base.length > 0 ? base : "edit"
}
