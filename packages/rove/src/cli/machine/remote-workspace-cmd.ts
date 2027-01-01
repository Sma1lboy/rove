import { spawnSync } from "node:child_process"
import { readFileSync, realpathSync } from "node:fs"
import { join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { flagValue, switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { quoteShellArg, quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { ensureMcpForwards, machineMcp } from "@sma1lboy/rove-core/machines/remote-mcp.ts"
import { isRemoteWorkspace, readRemoteWorkspace, rxPath } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"

function denyReply(reason: string): string {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  })
}

function hasBashHook(settings: unknown): boolean {
  const groups = (settings as { hooks?: { PreToolUse?: unknown } } | null)?.hooks?.PreToolUse
  if (!Array.isArray(groups)) return false
  return groups.some((group) => {
    const entry = group as { matcher?: unknown; hooks?: unknown }
    const matchers = typeof entry.matcher === "string" ? entry.matcher.split("|") : []
    if (!matchers.includes("Bash")) return false
    return (
      Array.isArray(entry.hooks) &&
      entry.hooks.some((hook) => {
        const command = (hook as { command?: unknown } | null)?.command
        return typeof command === "string" && command.includes("bash-hook")
      })
    )
  })
}

function settingsDisableHooks(value: string): string | null {
  let text = value
  if (!value.trimStart().startsWith("{")) {
    try {
      text = readFileSync(value, "utf8")
    } catch {
      return null
    }
  }
  try {
    const parsed = JSON.parse(text) as { disableAllHooks?: unknown }
    return parsed.disableAllHooks === true ? value : null
  } catch {
    return null
  }
}

export function claudeGuardIssue(dir: string, args: readonly string[], cwd = process.cwd()): string | null {
  if (!isRemoteWorkspace(dir)) {
    return `Rove: ${dir} is not a remote workspace link anymore; refusing to start Claude so Bash cannot run on this machine.`
  }
  if (realPath(cwd) !== realPath(dir)) {
    return `Rove: Claude started in ${cwd}, outside the remote workspace link ${dir}; its project hooks would not load, so refusing to start Claude because Bash would run on this machine.`
  }
  const settingsPath = join(dir, ".claude", "settings.json")
  let settings: unknown
  try {
    settings = JSON.parse(readFileSync(settingsPath, "utf8"))
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    return `Rove: could not read ${settingsPath} (${why}); refusing to start Claude because Bash would run on this machine without the remote workspace hooks.`
  }
  if (!hasBashHook(settings)) {
    return `Rove: ${settingsPath} has no Bash remote-workspace hook; refusing to start Claude because Bash would run on this machine.`
  }
  const separator = args.findIndex((arg) => arg === "--")
  const invoked = separator >= 0 ? args.slice(separator + 1) : args
  const argv = invoked.slice(1)
  if (switchFlag(argv, "--bare") === true) {
    return "Rove: Claude was started with --bare, which skips hooks; refusing to start Claude because Bash would run on this machine."
  }
  for (let i = 0; i < argv.length; i++) {
    const value =
      argv[i] === "--settings"
        ? argv[i + 1]
        : argv[i]?.startsWith("--settings=")
          ? argv[i]!.slice("--settings=".length)
          : undefined
    if (!value) continue
    const disabled = settingsDisableHooks(value)
    if (disabled) {
      return `Rove: Claude settings (${disabled}) set disableAllHooks, so the remote workspace hooks would not run; refusing to start Claude because Bash would run on this machine.`
    }
  }
  return null
}

export async function runRemoteWorkspaceSubcommand(args: readonly string[]): Promise<void> {
  const dir = flagValue(args, "--dir") ?? process.cwd()
  if (args[0] === "claude-guard") {
    const issue = claudeGuardIssue(dir, args)
    if (issue) {
      process.stderr.write(`${issue}\n`)
      process.exitCode = 78
    }
    return
  }
  if (!isRemoteWorkspace(dir)) {
    if (args[0] === "bash-hook" || args[0] === "file-hook") {
      process.stdout.write(
        denyReply(
          `Rove: ${dir} is not a remote workspace link anymore; refusing to run this tool on the local machine instead of failing silently.`,
        ),
      )
    }
    return
  }
  if (args[0] === "bash-hook") process.stdout.write(bashHookReply(await readAll(process.stdin), rxPath(dir)))
  else if (args[0] === "file-hook") process.stdout.write(fileHookReply(await readAll(process.stdin), dir))
  else if (args[0] === "mcp") await serveMcp(rxPath(dir))
  else if (args[0] === "mcp-hook") {
    const ws = readRemoteWorkspace(dir)
    if (ws) ensureMcpForwards(ws.machine, machineMcp(ws.machine))
  }
}

async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  let text = ""
  for await (const chunk of stream) text += chunk
  return text
}

const ROVE_COMMAND = /^\s*(?:[A-Za-z_]\w*=\S*\s+)*(?:\S*\/)?rove(?:\s|$)/

export function bashHookReply(payload: string, rx: string): string {
  let input: Record<string, unknown>
  try {
    input = (JSON.parse(payload) as { tool_input?: Record<string, unknown> }).tool_input ?? {}
  } catch {
    return denyReply(
      "Rove could not read the Bash tool input, so the remote workspace hook cannot rewrite this command; refusing to run it on the local machine.",
    )
  }
  const command = input.command
  if (typeof command !== "string") {
    return denyReply(
      "Rove could not find the Bash command in the tool input; refusing to run it on the local machine instead of risking a local command.",
    )
  }
  if (/^\s*(\S*\/)?rx\s/.test(command) || ROVE_COMMAND.test(command)) return ""
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      updatedInput: { ...input, command: `${quoteShellArg(rx)} ${quoteShellArg(command)}` },
    },
  })
}

export function fileHookReply(payload: string, dir: string): string {
  let call: { tool_input?: Record<string, unknown>; cwd?: string }
  try {
    call = JSON.parse(payload) as typeof call
  } catch {
    return denyReply(
      "Rove could not read the file tool input, so the remote workspace hook cannot check whether this path is in the project; refusing to run it on the local machine.",
    )
  }
  const input = call.tool_input ?? {}
  const named = [input.file_path, input.notebook_path, input.path].find((p) => typeof p === "string" && p)
  const target = resolve(call.cwd ?? dir, typeof named === "string" ? named : ".")
  const ws = readRemoteWorkspace(dir)
  const roots = [dir, realPath(dir), ...(ws ? [ws.path] : [])]
  if (!roots.some((root) => target === root || target.startsWith(`${root}/`))) return ""
  const where = ws ? `the machine "${ws.machine}", at ${ws.path}` : "another machine"
  return denyReply(
    `${target} is in the project, which is on ${where}. This tool only sees this machine. Use the workspace read / write / edit tools for the project's files (paths relative to its root), and the shell to search it (rg, find, ls): shell commands run there.`,
  )
}

function realPath(dir: string): string {
  try {
    return realpathSync(dir)
  } catch {
    return dir
  }
}

type Run = (command: string, stdin?: Buffer) => { readonly ok: boolean; readonly out: Buffer }

const runThrough =
  (rx: string): Run =>
  (command, stdin) => {
    const { status, stdout, stderr } = spawnSync(rx, [command], { input: stdin, maxBuffer: 64 * 1024 * 1024 })
    return { ok: status === 0, out: status === 0 || !stderr?.length ? (stdout ?? Buffer.alloc(0)) : stderr }
  }

const MARK = "@@rove-file@@"

const PRINT = 'm=$1; shift; printf %s "$m"; "$@"; e=$?; printf %s "$m"; exit $e'

const SAVE = [
  'mkdir -p -- "$(dirname -- "$1")" && t=$(mktemp) || exit 1;',
  'cat > "$t" && [ "$(wc -c < "$t")" -eq "$2" ] ||',
  '{ rm -f "$t"; echo "the new content did not arrive whole; $1 was not changed" >&2; exit 1; };',
  'trap "" HUP INT TERM;',
  'cat "$t" > "$1" || { echo "could not write $1; the new content is in $t" >&2; exit 1; };',
  'rm -f "$t"',
].join(" ")

const remoteSh = (script: string, ...args: string[]): string => quoteShellArgv(["sh", "-c", script, "sh", ...args])

const READ_LINES = 2000

const TOOLS = [
  {
    name: "read",
    description: `Read a file of the project. Returns its text; at most ${READ_LINES} lines unless offset/limit ask for a range.`,
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path, relative to the project root or absolute on that machine." },
        offset: { type: "number", description: "First line to return (1-based)." },
        limit: { type: "number", description: "How many lines to return." },
      },
      required: ["path"],
    },
  },
  {
    name: "write",
    description: "Create a file of the project or replace its whole content. Parent directories are created.",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"],
    },
  },
  {
    name: "edit",
    description:
      "Replace old_string with new_string in a file of the project. old_string must match exactly and occur once, unless replace_all is true.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        old_string: { type: "string" },
        new_string: { type: "string" },
        replace_all: { type: "boolean" },
      },
      required: ["path", "old_string", "new_string"],
    },
  },
]

export function callWorkspaceTool(run: Run, name: string, a: Record<string, unknown>): string {
  const path = typeof a.path === "string" ? a.path : ""
  if (!path) throw new Error("path is required")
  const must = (command: string, stdin?: Buffer): Buffer => {
    const res = run(command, stdin)
    if (!res.ok) throw new Error(res.out.toString("utf8").trim() || "failed")
    return res.out
  }
  const print = (...argv: string[]): Buffer => {
    const out = must(remoteSh(PRINT, MARK, ...argv))
    const from = out.indexOf(MARK)
    const to = out.lastIndexOf(MARK)
    if (from === to) throw new Error(`could not read ${path}`)
    return out.subarray(from + MARK.length, to)
  }
  const write = (content: Buffer) => must(remoteSh(SAVE, path, String(content.length)), content)
  if (name === "read") {
    const rawOffset = Number(a.offset)
    const rawLimit = Number(a.limit)
    const from = Math.max(1, Number.isFinite(rawOffset) ? Math.trunc(rawOffset) : 1)
    const count = Math.max(1, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : READ_LINES)
    const text = print("sed", "-n", "-e", `${from},${from + count}p`, "--", path).toString("utf8")
    const lines = text.split("\n")
    if (lines.length <= count + 1) return text
    return `${lines.slice(0, count).join("\n")}\n[cut at line ${from + count - 1}; pass offset to read on]`
  }
  if (name === "write") {
    if (typeof a.content !== "string") throw new Error("content is required")
    write(Buffer.from(a.content))
    return `wrote ${path}`
  }
  if (name === "edit") {
    const { old_string: from, new_string: to } = a
    if (typeof from !== "string" || typeof to !== "string" || !from)
      throw new Error("old_string and new_string are required")
    const bytes = (value: string) => Buffer.from(value).toString("latin1")
    const parts = print("cat", "--", path).toString("latin1").split(bytes(from))
    const hits = parts.length - 1
    if (hits === 0) throw new Error(`old_string not found in ${path}`)
    if (hits > 1 && a.replace_all !== true)
      throw new Error(`old_string occurs ${hits} times in ${path}; add context to make it unique, or pass replace_all`)
    write(Buffer.from(parts.join(bytes(to)), "latin1"))
    return `edited ${path} (${hits} replacement${hits === 1 ? "" : "s"})`
  }
  throw new Error(`unknown tool: ${name}`)
}

interface RpcMessage {
  readonly id?: number | string
  readonly method?: string
  readonly params?: Record<string, unknown>
}

export function mcpReply(run: Run, msg: RpcMessage): Record<string, unknown> | null {
  if (msg.id === undefined || !msg.method) return null
  const result = (value: unknown) => ({ jsonrpc: "2.0", id: msg.id, result: value })
  if (msg.method === "initialize") {
    return result({
      protocolVersion: typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "rove-workspace", version: CURRENT_VERSION },
    })
  }
  if (msg.method === "ping") return result({})
  if (msg.method === "tools/list") return result({ tools: TOOLS })
  if (msg.method === "tools/call") {
    const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
    try {
      const text = callWorkspaceTool(run, String(msg.params?.name ?? ""), args)
      return result({ content: [{ type: "text", text }] })
    } catch (err) {
      return result({
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        isError: true,
      })
    }
  }
  return { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `method not found: ${msg.method}` } }
}

async function serveMcp(rx: string): Promise<void> {
  const run = runThrough(rx)
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue
    let msg: RpcMessage
    try {
      msg = JSON.parse(line) as RpcMessage
    } catch {
      continue
    }
    const reply = mcpReply(run, msg)
    if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`)
  }
}
