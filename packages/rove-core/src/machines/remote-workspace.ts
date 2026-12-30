import { createHash } from "node:crypto"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs"
import { basename, dirname, join } from "node:path"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { REMOTE_WORKSPACE_FILE } from "@sma1lboy/rove-daemon/repo-id.ts"
import { homeDir } from "../env.ts"
import { HOLD_STDIN_OPEN, LOGIN_SHELL_COMMAND } from "../exec/remote-stop.ts"
import { runAsync } from "../lib/node/process/run-async.ts"
import { quoteShellArg, quoteShellArgv } from "../lib/pure/shell-command.ts"
import { isWindowsPath } from "./windows-remote.ts"
import { RX_HELP, SSH_SHELL_IS_CMD, SSH_SHELL_PROBE, windowsRshScript, windowsRxScript } from "./windows/rx.ts"

export { REMOTE_WORKSPACE_FILE }

export interface RemoteWorkspace {
  readonly machine: string
  readonly taskId: string
  readonly path: string
  readonly branch?: string
  readonly repoId?: string
}

export interface RemoteWorkspaceNote extends RemoteWorkspace {
  readonly system: string
  readonly mcp?: readonly string[]
}

export interface RemoteNotesFile {
  readonly file: string
  readonly text: (ws: RemoteWorkspaceNote) => string
}

export function remoteWorkspacesRoot(home = homeDir()): string {
  return join(home, ".rove", "remote-workspaces")
}

export function remotePathKey(path: string): string {
  return (isWindowsPath(path) ? path.replaceAll("\\", "/").toLowerCase() : path).replace(/(?<=.)\/+$/, "")
}

export function remoteWorkspaceDir(machine: string, path: string, name: string, home = homeDir()): string {
  const id = createHash("sha256")
    .update(`${machine}\0${remotePathKey(path)}`)
    .digest("hex")
    .slice(0, 12)
  return join(remoteWorkspacesRoot(home), id, machine, basename(name.replaceAll("\\", "/")) || "workspace")
}

export function readRemoteWorkspace(dir: string): RemoteWorkspace | null {
  try {
    const raw = JSON.parse(readFileSync(join(dir, REMOTE_WORKSPACE_FILE), "utf8")) as Partial<RemoteWorkspace>
    if (typeof raw.machine !== "string" || typeof raw.taskId !== "string" || typeof raw.path !== "string") return null
    return {
      machine: raw.machine,
      taskId: raw.taskId,
      path: raw.path,
      ...(typeof raw.branch === "string" ? { branch: raw.branch } : {}),
      ...(typeof raw.repoId === "string" ? { repoId: raw.repoId } : {}),
    }
  } catch {
    return null
  }
}

export function remoteLinksOn(machine: string, home = homeDir()): string[] {
  const root = remoteWorkspacesRoot(home)
  const dirs = (dir: string): string[] => {
    try {
      return readdirSync(dir).map((name) => join(dir, name))
    } catch {
      return []
    }
  }
  return dirs(root)
    .flatMap((id) => dirs(join(id, machine)))
    .filter((dir) => readRemoteWorkspace(dir)?.machine === machine)
}

export const isRemoteWorkspace = (dir: string): boolean => existsSync(join(dir, REMOTE_WORKSPACE_FILE))

export const remoteBinDir = (dir: string): string => join(dir, "bin")

export const rxPath = (dir: string): string => join(remoteBinDir(dir), "rx")

const SED_QUOTE = `sed "s/'/'\\\\\\\\''/g"`

export function rxScript(sshArgv: readonly string[], path: string, loginPath?: string): string {
  const pre = loginPath ? `export PATH=${quoteShellArg(loginPath)}:"$PATH"; ` : ""
  return [
    "#!/bin/sh",
    "# Rove: run one command in this task's workspace on another machine.",
    ...RX_HELP,
    `dir=${quoteShellArg(path)}`,
    `d=$(printf '%s' "$dir" | ${SED_QUOTE})`,
    `c=$(printf '%s' ${pre ? quoteShellArg(pre) : ""}"$1" | ${SED_QUOTE})`,
    ...(basename(sshArgv[0] ?? "") === "ssh" ? HOLD_STDIN_OPEN : ['watch="1 2"']),
    `exec ${quoteShellArgv(sshArgv)} "cd '$d' && exec "${quoteShellArg(LOGIN_SHELL_COMMAND)}"'$watch' '$c'"`,
    "",
  ].join("\n")
}

export function rshScript(sshArgv: readonly string[], path: string): string {
  const [ssh = "ssh", ...rest] = sshArgv
  return [
    "#!/bin/sh",
    "# Rove: open a shell in this task's workspace on another machine.",
    `dir=${quoteShellArg(path)}`,
    `d=$(printf '%s' "$dir" | ${SED_QUOTE})`,
    `exec ${quoteShellArgv([ssh, "-t", ...rest])} "cd '$d' && exec \\"\\\${SHELL:-sh}\\" -l"`,
    "",
  ].join("\n")
}

export const rshPath = (dir: string): string => join(remoteBinDir(dir), "rsh")

export function remoteShellInput(dir: string): string {
  return existsSync(rshPath(dir)) ? ` exec ${quoteShellArg(rshPath(dir))}\r` : ""
}

export function linkedWorktree(dir: string | undefined): { machine: string; taskId: string } | undefined {
  const ws = dir ? readRemoteWorkspace(dir) : null
  return ws ? { machine: ws.machine, taskId: ws.taskId } : undefined
}

export function remoteNotes(ws: RemoteWorkspaceNote): string {
  const where = `the machine "${ws.machine}"${ws.system ? ` (${ws.system})` : ""}`
  return [
    "# This project lives on another machine",
    "",
    `The project is not in this directory. It is on ${where}, at \`${ws.path}\`. This directory only links to it.`,
    "",
    "- Run every command as `rx '<command>'`. It runs in the project root there and passes stdin, output and the exit code through: `rx 'git status'`, `rx 'cat > src/a.ts' <<'EOF'`.",
    "- Each `rx` call starts in the project root; a `cd` does not carry over to the next call.",
    "- Read, search and edit the project's files through commands there. File tools that work on local paths only see this directory.",
    "- git, tests and builds all run there. Nothing of the project is on this machine.",
    ...whereThingsRun(
      ws,
      "- Run `rove` without `rx`: Rove and your task are on this machine, so `rove api …` reaches this Rove and takes this machine's paths.",
    ),
    "",
  ].join("\n")
}

export function whereThingsRun(ws: RemoteWorkspaceNote, roveLine: string): string[] {
  const forwarded = ws.mcp ?? []
  return [
    "",
    "## Which machine runs what",
    "",
    roveLine,
    `- Your MCP tools${forwarded.length > 0 ? " not listed below" : ""}, a browser among them, run on this machine, so \`localhost\` in them is this machine, not the project's.`,
    forwarded.length > 0
      ? `- These MCP servers are ${ws.machine}'s, forwarded here: ${forwarded.map((s) => `\`${s}\``).join(", ")}. A page served on ${ws.machine} (a dev server you started there) opens in its browser at ${ws.machine}'s own \`localhost\` address; use them for that.`
      : `- A page served on ${ws.machine} is not at this machine's \`localhost\`. To open it in ${ws.machine}'s own browser, the owner can forward that machine's browser MCP server: \`rove machine mcp ${ws.machine} <name> <url>\`; it shows up in new sessions as \`<name>-${ws.machine}\`.`,
    `- Earlier sessions in this project that ran from this directory can be resumed here. Sessions that ran natively on ${ws.machine} (the agent there) are stored on ${ws.machine} and cannot be resumed here; to continue one, use \`rove api add --machine ${ws.machine} --engine-there\` or start the session on ${ws.machine}.`,
  ]
}

function projectInstructions(text: string): string {
  return text.trim() ? `\n# The project's own instructions\n\n${text.trim()}\n` : ""
}

export interface LinkInput {
  readonly ws: RemoteWorkspace
  readonly sshArgv: readonly string[]
  readonly engineNotes: readonly RemoteNotesFile[]
  readonly repo: string
  readonly loginPath?: string
  readonly mcp?: readonly string[]
}

const MARK = "@@rove-workspace@@"

export function writeAtomic(file: string, text: string, mode?: number): void {
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, text)
  if (mode !== undefined) chmodSync(tmp, mode)
  renameSync(tmp, file)
}

export async function createRemoteLink(input: LinkInput, home = homeDir()): Promise<string> {
  const { ws } = input
  const dir = remoteWorkspaceDir(ws.machine, ws.path, input.repo, home)
  const created = !isRemoteWorkspace(dir)
  mkdirSync(remoteBinDir(dir), { recursive: true })
  writeAtomic(join(dir, REMOTE_WORKSPACE_FILE), `${JSON.stringify(ws, null, 2)}\n`)
  if (isWindowsPath(ws.path)) {
    const shell = await runAsync(input.sshArgv[0] ?? "ssh", [...input.sshArgv.slice(1), SSH_SHELL_PROBE], {
      timeoutMs: 30_000,
    })
    writeAtomic(rxPath(dir), windowsRxScript(input.sshArgv, ws.path, SSH_SHELL_IS_CMD.test(shell.stdout)), 0o755)
    writeAtomic(rshPath(dir), windowsRshScript(input.sshArgv, ws.path), 0o755)
  } else {
    writeAtomic(rxPath(dir), rxScript(input.sshArgv, ws.path, input.loginPath), 0o755)
    writeAtomic(rshPath(dir), rshScript(input.sshArgv, ws.path), 0o755)
  }
  const probe = await runAsync(
    rxPath(dir),
    [`uname -sm; echo ${MARK}; cat AGENTS.md 2>/dev/null || cat CLAUDE.md 2>/dev/null`],
    { timeoutMs: 30_000 },
  )
  if (!probe.ok && !probe.stdout.includes(MARK)) {
    if (created) removeRemoteLink(dir, home)
    throw new Error(`${ws.machine} did not answer at ${ws.path}: ${(probe.stderr || "ssh failed").trim()}`)
  }
  const [system = "", ...rest] = probe.stdout.split(`\n${MARK}\n`)
  const note: RemoteWorkspaceNote = { ...ws, system: system.trim(), ...(input.mcp?.length ? { mcp: input.mcp } : {}) }
  const project = projectInstructions(rest.join(`\n${MARK}\n`))
  writeAtomic(join(dir, "AGENTS.md"), remoteNotes(note) + project)
  for (const notes of input.engineNotes) writeAtomic(join(dir, notes.file), notes.text(note) + project)
  return dir
}

export function removeRemoteLink(dir: string, home = homeDir()): void {
  if (!pathWithin(remoteWorkspacesRoot(home), dir) || !isRemoteWorkspace(dir)) return
  rmSync(dir, { recursive: true, force: true })
  for (const parent of [dirname(dir), dirname(dirname(dir))]) {
    try {
      rmdirSync(parent)
    } catch {}
  }
}
