import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { quoteShellArg, quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import {
  type RemoteWorkspaceNote,
  readRemoteWorkspace,
  remoteBinDir,
  whereThingsRun,
} from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { resolveRoveSpawn } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { type ForwardedMcp, ensureMcpForwards, machineMcp } from "../../../machines/remote-mcp.ts"

const SERVER = "rove-files"

const LOCAL_FILE_TOOLS = "Read|Edit|Write|Glob|Grep|NotebookEdit"

export const CLAUDE_SKIP_PROMPT_SETTINGS = '{"skipDangerousModePermissionPrompt":true}'

export function claudeRemoteWorkspaceSettings(
  linkDir: string,
  self: (subcommand: readonly string[]) => readonly string[] = resolveRoveSpawn,
  forwarded: readonly ForwardedMcp[] = [],
): Record<string, unknown> {
  const shim = (verb: string) => self(["remote-workspace", verb, "--dir", linkDir])
  const hook = (matcher: string, verb: string) => ({
    matcher,
    hooks: [{ type: "command", command: quoteShellArgv(shim(verb)) }],
  })
  const PreToolUse = [hook("Bash", "bash-hook"), hook(LOCAL_FILE_TOOLS, "file-hook")]
  if (forwarded.length > 0) PreToolUse.push(hook(forwarded.map((f) => `mcp__${f.server}__.*`).join("|"), "mcp-hook"))
  return {
    skipDangerousModePermissionPrompt: true,
    hooks: { PreToolUse },
  }
}

function withoutRoveSettings(argv: readonly string[]): readonly string[] {
  const kept: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === "--settings" && argv[i + 1] === CLAUDE_SKIP_PROMPT_SETTINGS) {
      i++
      continue
    }
    if (arg === `--settings=${CLAUDE_SKIP_PROMPT_SETTINGS}`) continue
    kept.push(arg)
  }
  return kept
}

function claudeGuardScript(linkDir: string, self: (subcommand: readonly string[]) => readonly string[]): string {
  const guard = quoteShellArgv(self(["remote-workspace", "claude-guard", "--dir", linkDir]))
  return [
    "#!/bin/sh",
    `__rove_dir=${quoteShellArg(remoteBinDir(linkDir))}`,
    '__rove_path=":$PATH:"',
    'while :; do case "$__rove_path" in',
    '*":$__rove_dir:"*) __rove_path="${__rove_path%%":$__rove_dir:"*}:${__rove_path#*":$__rove_dir:"}";;',
    "*) break;;",
    "esac; done",
    "__rove_path=${__rove_path#:}",
    "PATH=${__rove_path%:}",
    "export PATH",
    '__rove_real=$(command -v claude 2>/dev/null) || { printf "%s\\n" "Rove: the real claude CLI is not on PATH; refusing to start Claude in a remote workspace." >&2; exit 127; }',
    `if ! ${guard} -- "$__rove_real" "$@"; then exit 78; fi`,
    'exec "$__rove_real" "$@"',
    "",
  ].join("\n")
}

export function installClaudeRemoteWorkspace(
  linkDir: string,
  self: (subcommand: readonly string[]) => readonly string[] = resolveRoveSpawn,
  forwards: (linkDir: string) => readonly ForwardedMcp[] = forwardedForLink,
): void {
  const forwarded = forwards(linkDir)
  const settings = claudeRemoteWorkspaceSettings(linkDir, self, forwarded)
  try {
    mkdirSync(join(linkDir, ".claude"), { recursive: true })
    mkdirSync(remoteBinDir(linkDir), { recursive: true })
    writeFileSync(join(linkDir, ".claude", "settings.json"), `${JSON.stringify(settings, null, 2)}\n`)
    const guard = join(remoteBinDir(linkDir), "claude")
    writeFileSync(guard, claudeGuardScript(linkDir, self))
    chmodSync(guard, 0o755)
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    throw new Error(`could not install Claude remote workspace hooks in ${linkDir}: ${why}`)
  }
}

export function claudeRemoteWorkspaceArgv(
  base: readonly string[],
  linkDir: string,
  self: (subcommand: readonly string[]) => readonly string[] = resolveRoveSpawn,
  forwards: (linkDir: string) => readonly ForwardedMcp[] = forwardedForLink,
): readonly string[] {
  const forwarded = forwards(linkDir)
  installClaudeRemoteWorkspace(linkDir, self, () => forwarded)
  const shim = (verb: string) => self(["remote-workspace", verb, "--dir", linkDir])
  const [command = "", ...args] = shim("mcp")
  const servers: Record<string, unknown> = { [SERVER]: { command, args } }
  for (const f of forwarded) servers[f.server] = { type: "http", url: f.url }
  return [...withoutRoveSettings(base), `--mcp-config=${JSON.stringify({ mcpServers: servers })}`]
}

function forwardedForLink(linkDir: string): readonly ForwardedMcp[] {
  const ws = readRemoteWorkspace(linkDir)
  if (!ws) return []
  const forwards = machineMcp(ws.machine)
  ensureMcpForwards(ws.machine, forwards)
  return forwards
}

export function claudeRemoteNotes(ws: RemoteWorkspaceNote): string {
  const where = `the machine "${ws.machine}"${ws.system ? ` (${ws.system})` : ""}`
  return [
    "# This project lives on another machine",
    "",
    `The project is not in this directory. It is on ${where}, at \`${ws.path}\`. This directory only links to it, and the environment details you were given describe this machine, not that one.`,
    "",
    "- Your Bash tool already runs every command there, in the project root. Use it as usual for git, tests, builds and searching (`rg`, `ls`, `find`).",
    "- Each Bash call starts in the project root; a `cd` does not carry over to the next call.",
    `- Read and change files with the \`mcp__${SERVER}__read\`, \`mcp__${SERVER}__write\` and \`mcp__${SERVER}__edit\` tools. Paths are relative to the project root.`,
    "- Read, Edit, Write, Glob and Grep work on this machine only. Use them for files outside the project (your own notes, skills, attachments); they cannot see the project.",
    ...whereThingsRun(
      ws,
      "- A Bash command that starts with `rove` stays on this machine: Rove and your task are here, so `rove api …` reaches this Rove and takes this machine's paths. It runs here whole, so keep project commands out of that line.",
    ),
    "",
  ].join("\n")
}
