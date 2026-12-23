import { basename } from "node:path"
import { type ProcRow, foregroundEngine, foregroundEngineIn } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { recordSpawn } from "@sma1lboy/rove-core/lib/node/process/spawn-profile.ts"
import type { WireSplitNode } from "@sma1lboy/rove-core/tabs/split-wire.ts"
import type { TaskTabRow } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"

const SHELLS = new Set("sh bash zsh fish dash ash ksh mksh tcsh csh nu elvish xonsh pwsh powershell cmd".split(" "))
const HOSTS = new Set("ssh mosh su sudo doas tmux screen docker podman kubectl".split(" "))

export type PaneReader = "agent" | "starting" | "none"

const LAUNCHES = /^\S*sh(?:\.exe)?\s+(?:\S+\s+)*?-\w*c\s/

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

export function readsTty(rows: readonly TtyRow[], pid: number, command: readonly string[]): PaneReader {
  const front = rows.find((row) => row.pid === pid)?.tpgid ?? 0
  if (front <= 0) return "none"
  const programs = rows.filter((row) => row.pgid === front && programNames(row.args).length > 0)
  if (
    foregroundEngineIn(
      programs.map((row) => ({ ...row, ppid: 0 })),
      0,
    )
  )
    return "agent"
  const launched = new Set(command.join(" ").split(/[^\w.+-]+/))
  if (programs.some((row) => programNames(row.args).some((name) => launched.has(name)))) return "agent"
  const opener = rows.find((row) => row.pid === pid)?.args ?? ""
  const behind = rows.some((row) => row.ppid === pid && row.pgid !== front)
  return front === pid && programs.length === 0 && !behind && LAUNCHES.test(opener) ? "starting" : "none"
}

export function parseTtyRows(text: string): TtyRow[] {
  return text.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S.*)$/.exec(line)
    return m
      ? [{ pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), tpgid: Number(m[4]), args: m[5] as string }]
      : []
  })
}

export async function paneReader(pid: number, command: readonly string[]): Promise<PaneReader> {
  if (process.platform === "win32") return (await foregroundEngine(pid)) ? "agent" : "none"
  const argv = ["ps", "-A", "-ww", "-o", "pid=,ppid=,pgid=,tpgid=,args="]
  recordSpawn("bridge.paneReader", argv)
  const proc = Bun.spawn(argv, { stdout: "pipe", stderr: "ignore", timeout: 5000 })
  return readsTty(parseTtyRows(await new Response(proc.stdout).text()), pid, command)
}

function leafOf(node: WireSplitNode, id: string): Extract<WireSplitNode, { kind: "leaf" }> | undefined {
  if (node.kind === "leaf") return node.id === id ? node : undefined
  for (const child of node.children) {
    const leaf = leafOf(child, id)
    if (leaf) return leaf
  }
  return undefined
}

export function farPaneReader(
  rows: readonly TaskTabRow[],
  command: string | undefined,
  tabId: string,
  leafId?: string,
): PaneReader {
  const tab = rows.find((row) => row.id === tabId)
  if (!tab) return "none"
  if (leafId !== undefined) return tab.split && leafOf(tab.split.root, leafId)?.liveVendor ? "agent" : "none"
  const shell = !!command && programNames(command).length === 0
  if (tab.kind !== "engine" || tab.engineAlive === false) return "none"
  if (tab.engineAlive === null) return "starting"
  return tab.liveVendor !== null || !shell ? "agent" : "none"
}
