import { basename } from "node:path"
import { type ProcRow, foregroundEngine, foregroundEngineIn } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"
import type { WireSplitNode } from "@sma1lboy/rove-core/tabs/split-wire.ts"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"

const SHELLS = new Set("sh bash zsh fish dash ash ksh mksh tcsh csh nu elvish xonsh pwsh powershell cmd".split(" "))
const HOSTS = new Set("ssh mosh su sudo doas tmux screen docker podman kubectl".split(" "))

export interface TtyRow extends ProcRow {
  readonly pgid: number
  readonly tpgid: number
}

function programNames(line: string): readonly string[] {
  const words = line.trim().split(/\s+/)
  while (words[0] && (basename(words[0]) === "env" || /^[A-Za-z_]\w*=/.test(words[0]))) words.shift()
  const [first = "", second = ""] = words
  const program = basename(first)
    .replace(/^-/, "")
    .replace(/\.exe$/i, "")
  const script = second.startsWith("-") ? "" : basename(second)
  if (HOSTS.has(program)) return []
  return (SHELLS.has(program) ? [script] : [program, script]).filter(Boolean)
}

export function agentReadsTty(rows: readonly TtyRow[], pid: number, command: readonly string[]): boolean {
  const front = rows.find((row) => row.pid === pid)?.tpgid ?? 0
  if (front <= 0) return false
  const programs = rows.filter((row) => row.pgid === front && programNames(row.args).length > 0)
  if (
    foregroundEngineIn(
      programs.map((row) => ({ ...row, ppid: 0 })),
      0,
    )
  )
    return true
  const launched = new Set(command.join(" ").split(/[^\w.+-]+/))
  return programs.some((row) => programNames(row.args).some((name) => launched.has(name)))
}

export function parseTtyRows(text: string): TtyRow[] {
  return text.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S.*)$/.exec(line)
    return m
      ? [{ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), tpgid: Number(m[4]), args: m[5] as string }]
      : []
  })
}

export async function agentReads(pid: number, command: readonly string[]): Promise<boolean> {
  if (process.platform === "win32") return (await foregroundEngine(pid)) !== null
  const argv = ["ps", "-A", "-ww", "-o", "pid=,ppid=,pgid=,tpgid=,args="]
  recordSpawn("bridge.agentReads", argv)
  const proc = Bun.spawn(argv, { stdout: "pipe", stderr: "ignore", timeout: 5000 })
  return agentReadsTty(parseTtyRows(await new Response(proc.stdout).text()), pid, command)
}

function leafOf(node: WireSplitNode, id: string): Extract<WireSplitNode, { kind: "leaf" }> | undefined {
  if (node.kind === "leaf") return node.id === id ? node : undefined
  for (const child of node.children) {
    const leaf = leafOf(child, id)
    if (leaf) return leaf
  }
  return undefined
}

export function farAgentInPane(
  rows: readonly TaskTabRow[],
  command: string | undefined,
  tabId: string,
  leafId?: string,
): boolean {
  const tab = rows.find((row) => row.id === tabId)
  if (!tab) return false
  if (leafId !== undefined) return !!(tab.split && leafOf(tab.split.root, leafId)?.liveVendor)
  const shell = !!command && programNames(command).length === 0
  return tab.kind === "engine" && tab.engineAlive === true && (tab.liveVendor !== null || !shell)
}
