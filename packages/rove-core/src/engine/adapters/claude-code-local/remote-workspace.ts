import { quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import {
  type RemoteWorkspaceNote,
  readRemoteWorkspace,
  whereThingsRun,
} from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { resolveRoveSpawn } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { type ForwardedMcp, ensureMcpForwards, machineMcp } from "../../../machines/remote-mcp.ts"

const SERVER = "rove-files"

const LOCAL_FILE_TOOLS = "Read|Edit|Write|Glob|Grep|NotebookEdit"

export function claudeRemoteWorkspaceArgv(
  base: readonly string[],
  linkDir: string,
  self: (subcommand: readonly string[]) => readonly string[] = resolveRoveSpawn,
  forwards: (linkDir: string) => readonly ForwardedMcp[] = forwardedForLink,
): readonly string[] {
  const shim = (verb: string) => self(["remote-workspace", verb, "--dir", linkDir])
  const [command = "", ...args] = shim("mcp")
  const hook = (matcher: string, verb: string) => ({
    matcher,
    hooks: [{ type: "command", command: quoteShellArgv(shim(verb)) }],
  })
  const forwarded = forwards(linkDir)
  const PreToolUse = [hook("Bash", "bash-hook"), hook(LOCAL_FILE_TOOLS, "file-hook")]
  if (forwarded.length > 0) PreToolUse.push(hook(forwarded.map((f) => `mcp__${f.server}__.*`).join("|"), "mcp-hook"))
  const servers: Record<string, unknown> = { [SERVER]: { command, args } }
  for (const f of forwarded) servers[f.server] = { type: "http", url: f.url }
  return [
    ...base,
    `--settings=${JSON.stringify({ hooks: { PreToolUse } })}`,
    `--mcp-config=${JSON.stringify({ mcpServers: servers })}`,
  ]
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
