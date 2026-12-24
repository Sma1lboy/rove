import { execFile, spawn } from "node:child_process"
import { findClaudeBinary } from "./binary.ts"

const PROBE_TIMEOUT_MS = 30_000
const MCP_WAIT_MS = 6_000
const MCP_POLL_MS = 500
const WANTED_POLL_MS = 500
const PS_TIMEOUT_MS = 5_000

export interface ProbeAsk {
  readonly mcp?: boolean
  readonly wanted?: () => boolean
}

export type RunProbe = (sessionId: string, cwd: string, model?: string, ask?: ProbeAsk) => Promise<string>

const request = (subtype: string): string =>
  `${JSON.stringify({ type: "control_request", request_id: subtype, request: { subtype } })}\n`

type Started = { readonly pid: number; readonly ppid: number; readonly at: string }

function processTable(): Promise<Started[]> {
  return new Promise((resolve) => {
    execFile(
      "ps",
      ["-A", "-o", "pid=,ppid=,lstart="],
      { timeout: PS_TIMEOUT_MS, maxBuffer: 16_000_000, env: { ...process.env, LC_ALL: "C" } },
      (_err, stdout) =>
        resolve(
          stdout.split("\n").flatMap((line) => {
            const row = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(line)
            return row ? [{ pid: Number(row[1]), ppid: Number(row[2]), at: row[3] as string }] : []
          }),
        ),
    )
  })
}

function familyOf(root: number, table: readonly Started[]): Started[] {
  const family = table.filter((row) => row.pid === root)
  for (const parent of family) family.push(...table.filter((row) => row.ppid === parent.pid && row.pid !== parent.pid))
  return family
}

async function endFamily(root: number, recorded: readonly Started[]): Promise<void> {
  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      execFile("taskkill", ["/T", "/F", "/PID", String(root)], { timeout: PS_TIMEOUT_MS, windowsHide: true }, () =>
        resolve(),
      )
    })
    return
  }
  const table = await processTable()
  const same = new Set(table.map((row) => `${row.pid} ${row.at}`))
  const alive = recorded.filter((row) => same.has(`${row.pid} ${row.at}`))
  const pids = new Set(alive.flatMap((row) => familyOf(row.pid, table)).map((row) => row.pid))
  for (const pid of pids)
    try {
      process.kill(pid, "SIGKILL")
    } catch {}
}

async function runOnce(sessionId: string, cwd: string, model?: string, ask: ProbeAsk = {}): Promise<string> {
  const binary = await findClaudeBinary()
  return new Promise((resolve, reject) => {
    const child = spawn(
      binary,
      [
        "-p",
        "--resume",
        sessionId,
        "--fork-session",
        "--no-session-persistence",
        "--settings",
        JSON.stringify({ disableAllHooks: true }),
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        ...(ask.mcp ? [] : ["--strict-mcp-config"]),
        ...(model ? ["--model", model] : []),
      ],
      { cwd, stdio: ["pipe", "pipe", "ignore"] },
    )
    const startedAt = Date.now()
    let family: Started[] = []
    let ending: Promise<void> | undefined
    const record = async () => {
      if (process.platform === "win32" || !child.pid) return
      const now = familyOf(child.pid, await processTable())
      if (now.length > 0) family = now
    }
    const end = () => {
      ending ??= record().then(() => endFamily(child.pid ?? 0, family))
    }
    const timer = setTimeout(end, PROBE_TIMEOUT_MS)
    const watch = setInterval(() => ask.wanted?.() === false && end(), WANTED_POLL_MS)
    let out = ""
    let seen = 0
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8")
      for (let next = out.indexOf("\n", seen); next >= 0; next = out.indexOf("\n", seen)) {
        const line = out.slice(seen, next)
        seen = next + 1
        if (!line.includes('"control_response"')) continue
        if (!line.includes('"request_id":"mcp_status"')) void (ask.mcp ? record() : Promise.resolve()).then(() => child.stdin.end())
        else if (line.includes('"status":"pending"') && Date.now() - startedAt < MCP_WAIT_MS)
          setTimeout(() => child.stdin.write(request("mcp_status")), MCP_POLL_MS)
        else child.stdin.write(request("get_context_usage"))
      }
    })
    child.on("error", (err) => {
      clearTimeout(timer)
      clearInterval(watch)
      reject(err)
    })
    child.on("close", () => {
      clearTimeout(timer)
      clearInterval(watch)
      void (ending ?? (family.length > 0 ? endFamily(0, family) : Promise.resolve())).then(() => resolve(out))
    })
    child.stdin.on("error", () => {})
    child.stdin.write(request(ask.mcp ? "mcp_status" : "get_context_usage"))
  })
}

let last: Promise<unknown> = Promise.resolve()

export const runClaude: RunProbe = (sessionId, cwd, model, ask) => {
  const turn = last.then(() => (ask?.wanted?.() === false ? "" : runOnce(sessionId, cwd, model, ask)))
  last = turn.catch(() => {})
  return turn
}
