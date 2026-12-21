import { execFile } from "node:child_process"
import { appendFileSync, renameSync, statSync } from "node:fs"
import { readFile } from "node:fs/promises"
import type { ProcessMetric } from "electron"
import { wrapSpawnWithDisclaim } from "./disclaim"

const MAX_BYTES = 5 * 1024 * 1024
const FIRST_SAMPLE_MS = 5_000
const EVERY_MS = 60_000
const WARN_MB = 2048
const GPU_DETAIL_THRESHOLD_MB = 512
const GPU_DETAIL_INTERVAL_MS = 10 * 60_000
const GPU_DETAIL_GROWTH_MB = 64

let file: string | null = null
let size = 0

export function openLog(path: string): void {
  file = path
  try {
    size = statSync(path).size
  } catch {
    size = 0
  }
}

export function writeLog(line: string): void {
  if (!file) return
  const text = `${new Date().toISOString()} ${line}\n`
  try {
    if (size + text.length > MAX_BYTES) {
      renameSync(file, `${file}.1`)
      size = 0
    }
    appendFileSync(file, text, "utf8")
    size += text.length
  } catch {}
}

export function parseMacTopMem(stdout: string): Map<number, number> {
  const out = new Map<number, number>()
  for (const line of stdout.split("\n")) {
    const m = /^\s*(\d+)\s+([\d.]+)([BKMG])[+-]?\s*$/.exec(line)
    if (!m) continue
    const n = Number(m[2])
    const mb = m[3] === "G" ? n * 1024 : m[3] === "M" ? n : m[3] === "K" ? n / 1024 : n / 1048576
    out.set(Number(m[1]), Math.round(mb))
  }
  return out
}

const ZERO_BYTES = /^0(?:\.0+)?\s*B$/i

export function parseMacFootprintSummary(stdout: string): string | null {
  let phys: string | null = null
  let peak: string | null = null
  let recl: string | null = null
  const categories: string[] = []
  for (const line of stdout.split("\n")) {
    const aux = /^\s*(phys_footprint|phys_footprint_peak):\s*(.+?)\s*$/.exec(line)
    if (aux) {
      const value = aux[2].replace(/\s+/g, "")
      if (aux[1] === "phys_footprint") phys = value
      else peak = value
      continue
    }
    const row = /^\s*([\d.]+\s*[BKMG]B?)\s+[\d.]+\s*[BKMG]B?\s+([\d.]+\s*[BKMG]B?)\s+(\d+)\s+(.+?)\s*$/i.exec(line)
    if (!row) continue
    const name = row[4].trim()
    if (name === "TOTAL") {
      if (!ZERO_BYTES.test(row[2].trim())) recl = row[2].replace(/\s+/g, "")
      continue
    }
    if (categories.length >= 4 || ZERO_BYTES.test(row[1].trim())) continue
    categories.push(`${name}=${row[1].replace(/\s+/g, "")}(${row[3]}r)`)
  }
  if (!phys && !peak && !recl && categories.length === 0) return null
  const parts = [phys ? `phys=${phys}` : "", peak ? `peak=${peak}` : "", recl ? `recl=${recl}` : ""].filter(Boolean)
  if (categories.length > 0) parts.push(`top=[${categories.join(", ")}]`)
  return parts.join(" ")
}

export async function gpuFootprintSummary(pid: number): Promise<string | null> {
  if (process.platform !== "darwin") return null
  const wrapped = wrapSpawnWithDisclaim("footprint", ["-p", String(pid)])
  const stdout = await new Promise<string>((resolve) => {
    execFile(wrapped.command, wrapped.args, { encoding: "utf8", timeout: 10_000 }, (_err, text) => resolve(text ?? ""))
  })
  return parseMacFootprintSummary(stdout)
}

export function watchMemory(
  bridgePid: () => number | undefined,
  getMetrics: () => readonly ProcessMetric[],
): () => void {
  let stopped = false
  let sampling = false
  let lastGpuPid = -1
  let lastGpuMb = 0
  let lastGpuAt = 0
  const sample = async () => {
    if (stopped || sampling) return
    sampling = true
    try {
      const procs = getMetrics().map((m) => ({
        pid: m.pid,
        kind: m.type === "Browser" ? "main" : m.type.toLowerCase(),
        fallbackMb: Math.round(m.memory.workingSetSize / 1024),
      }))
      const bridge = bridgePid()
      if (bridge) procs.push({ pid: bridge, kind: "bridge", fallbackMb: 0 })
      const charged = await chargedMb(procs.map((p) => p.pid))
      if (stopped) return
      let total = 0
      const parts: string[] = []
      let gpuProc: { pid: number; mb: number } | null = null
      for (const p of procs) {
        const mb = charged.get(p.pid) ?? p.fallbackMb
        total += mb
        parts.push(`${p.kind}(${p.pid})=${mb}`)
        if (p.kind === "gpu") gpuProc = { pid: p.pid, mb }
        if (mb > WARN_MB) writeLog(`WARN ${p.kind}(${p.pid}) at ${mb} MB`)
      }
      writeLog(`mem total=${total}MB ${parts.join(" ")}`)
      if (gpuProc && process.platform === "darwin") {
        const now = Date.now()
        const debug = Boolean(process.env.ROVE_DESKTOP_DEBUG)
        const changedPid = gpuProc.pid !== lastGpuPid
        const grew = gpuProc.mb >= lastGpuMb + GPU_DETAIL_GROWTH_MB
        const due = now - lastGpuAt >= GPU_DETAIL_INTERVAL_MS
        if ((debug || gpuProc.mb >= GPU_DETAIL_THRESHOLD_MB) && (changedPid || grew || due)) {
          const detail = await gpuFootprintSummary(gpuProc.pid)
          if (!stopped && detail) {
            lastGpuPid = gpuProc.pid
            lastGpuMb = gpuProc.mb
            lastGpuAt = now
            writeLog(`gpu-detail(${gpuProc.pid}) ${detail}`)
          }
        }
      }
    } finally {
      sampling = false
    }
  }
  const initial = setTimeout(() => void sample(), FIRST_SAMPLE_MS)
  initial.unref()
  const timer = setInterval(() => void sample(), EVERY_MS)
  timer.unref()
  return () => {
    stopped = true
    clearTimeout(initial)
    clearInterval(timer)
  }
}

async function chargedMb(pids: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  if (pids.length === 0) return out
  if (process.platform === "darwin") {
    const args = ["-l", "1", "-stats", "pid,mem", ...pids.flatMap((pid) => ["-pid", String(pid)])]
    const wrapped = wrapSpawnWithDisclaim("top", args)
    const stdout = await new Promise<string>((resolve) => {
      execFile(wrapped.command, wrapped.args, { encoding: "utf8", timeout: 10_000 }, (_err, text) =>
        resolve(text ?? ""),
      )
    })
    return parseMacTopMem(stdout)
  }
  if (process.platform === "linux") {
    await Promise.all(
      pids.map(async (pid) => {
        try {
          const status = await readFile(`/proc/${pid}/status`, "utf8")
          const kb = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(status)?.[1] ?? 0)
          out.set(pid, Math.round((kb("VmRSS") + kb("VmSwap")) / 1024))
        } catch {}
      }),
    )
  }
  return out
}
