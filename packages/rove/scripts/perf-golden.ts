import { mkdtempSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setRoveEnv } from "@sma1lboy/rove-daemon/compat-env.ts"

const JSON_MODE = process.argv.includes("--json")
const FAST = process.argv.includes("--fast")
const PKG_ROOT = join(import.meta.dir, "..")

const GOLDEN = {
  "cli-startup-ms": 2500,
  "pty-spawn-ms": 1500,
  "pty-wake-ms": 200,
  "vt-1mb-parse-ms": 3000,
  "daemon-connect-replay-ms": 500,
  "daemon-rpc-p50-ms": 20,
  "mem-per-tab-mb": 18,
  "park-heap-reclaim-pct-min": 40,
  "binary-size-mb": 150,
  "binary-compile-ms": 240_000,
}

setRoveEnv("HOME_DIR", mkdtempSync(join(tmpdir(), "rove-perf-golden-")))
setRoveEnv("PTY_IDLE_EXIT_MS", "2000")

const { PtyRegistry, PARK_QUIET_MS } = await import("../src/tui/panes/terminal/registry.ts")
const { XtermTaskPty } = await import("../src/tui/panes/terminal/pty-xterm-base.ts")

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const rssMb = () => process.memoryUsage().rss / 1048576
const heapStats = () =>
  (require("bun:jsc") as { heapStats(): { heapSize: number; extraMemorySize: number } }).heapStats()
const heapMb = () => (heapStats().heapSize + heapStats().extraMemorySize) / 1048576
const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0
const text = (p: { capture(): readonly (readonly { text: string }[])[] }) =>
  p
    .capture()
    .map((row) => row.map((c) => c.text).join(""))
    .join("\n")

const BASH = { command: ["/bin/bash", "--norc", "--noprofile", "-i"], cols: 180, rows: 50 }
const results: { metric: string; value: number; ceiling: number; ok: boolean; unit: string; skipped?: boolean }[] = []
function record(metric: keyof typeof GOLDEN, value: number, unit: string): void {
  const ceiling = GOLDEN[metric]
  const ok = metric.endsWith("-min") ? value >= ceiling : value <= ceiling
  results.push({ metric, value: Math.round(value * 10) / 10, ceiling, ok, unit })
}

{
  const runs: number[] = []
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now()
    Bun.spawnSync(["bun", join(PKG_ROOT, "src/cli/rove.ts"), "--version"], { stdout: "ignore", stderr: "ignore" })
    runs.push(performance.now() - t0)
  }
  record("cli-startup-ms", median(runs), "ms")
}

{
  class FakeTransportPty extends XtermTaskPty {
    protected transportWrite(_data: string): void {}
    protected transportResize(_cols: number, _rows: number): void {}
    protected transportKill(): void {}
    pump(data: string): void {
      this.feed(data)
    }
  }
  const pty = new FakeTransportPty({ taskId: "vt", cwd: "/", cols: 180, rows: 50 })
  const off = pty.onData(() => {})
  const line = `${"x".repeat(96)}\r\n`
  const chunk = line.repeat(107)
  const t0 = performance.now()
  for (let i = 0; i < 100; i++) pty.pump(chunk)
  pty.pump("VT_DONE_MARK\r\n")
  while (!text(pty).includes("VT_DONE_MARK")) {
    if (performance.now() - t0 > 30_000) throw new Error("vt probe: timeout")
    await sleep(5)
  }
  record("vt-1mb-parse-ms", performance.now() - t0, "ms")
  off()
  pty.kill()
}

{
  const { startDaemonServer } = await import("@sma1lboy/rove-daemon/daemon/runtime/server.ts")
  const { daemonRuntime } = await import("../src/core/daemon-runtime.ts")
  const { RoveDaemonClient } = await import("@sma1lboy/rove-daemon/client/index.ts")
  const dir = mkdtempSync(join(tmpdir(), "rove-perf-daemon-"))
  const orch = {
    subscribeTasks: (listener: (snapshot: unknown[]) => void) => {
      listener([])
      return () => {}
    },
    listTasks: () => [],
    activeTaskSignal: () => () => null,
    settleProjectRows: async () => {},
  } as unknown as Awaited<ReturnType<Parameters<typeof startDaemonServer>[0]>>
  const server = await startDaemonServer(() => orch, {
    runtime: daemonRuntime,
    socketPath: join(dir, "daemon.sock"),
    pidPath: join(dir, "daemon.pid"),
    homeDir: dir,
    updatePollMs: 0,
    autoTitlePollMs: 0,
    uiPrefsDebounceMs: 0,
    keybindingsDebounceMs: 25,
    worktreeChangesTickMs: 0,
  })
  const client = new RoveDaemonClient(join(dir, "daemon.sock"))
  let sawSnapshot = false
  client.on("task.snapshot", () => {
    sawSnapshot = true
  })
  const t0 = performance.now()
  await client.connect()
  await client.subscribe()
  while (!sawSnapshot) {
    if (performance.now() - t0 > 10_000) throw new Error("daemon probe: no snapshot replay")
    await sleep(2)
  }
  record("daemon-connect-replay-ms", performance.now() - t0, "ms")
  const rpcs: number[] = []
  for (let i = 0; i < 20; i++) {
    const r0 = performance.now()
    await client.request("daemon.status", {})
    rpcs.push(performance.now() - r0)
  }
  record("daemon-rpc-p50-ms", median(rpcs), "ms")
  client.close()
  await server.close().catch(() => {})
}

const reg = new PtyRegistry()

{
  const warm = reg.acquire("perf::warmup", "/tmp", BASH)
  await new Promise<void>((resolve) => {
    const off = warm.onData(() => {
      off()
      resolve()
    })
  })
  const t0 = performance.now()
  const pty = reg.acquire("perf::spawn", "/tmp", BASH)
  await new Promise<void>((resolve) => {
    const off = pty.onData(() => {
      off()
      resolve()
    })
  })
  record("pty-spawn-ms", performance.now() - t0, "ms")
}

{
  const pty = reg.acquire("perf::wake", "/tmp", BASH)
  const off = pty.onData(() => {})
  await sleep(1200)
  pty.write("seq -f 'line %g of padded output to fill the host ring buffer' 1 8000; echo WAKE_MARK_$((900+9))\r")
  await sleep(5000)
  off()
  if (!text(pty).includes("WAKE_MARK_909")) throw new Error("wake probe: marker missing pre-park")
  const runs: number[] = []
  for (let i = 0; i < 3; i++) {
    reg.parkIdle(0)
    await sleep(150)
    const t0 = performance.now()
    const woken = reg.acquire("perf::wake", "/tmp", BASH)
    const offW = woken.onData(() => {})
    while (!text(woken).includes("WAKE_MARK_909")) {
      if (performance.now() - t0 > 10_000) throw new Error("wake probe: timeout")
      await sleep(5)
    }
    runs.push(performance.now() - t0)
    offW()
  }
  record("pty-wake-ms", median(runs), "ms")
}

{
  const rss1 = rssMb()
  Bun.gc(true)
  const heapBase = heapMb()
  let unsubs: (undefined | (() => void))[] = []
  for (let i = 0; i < 10; i++) {
    const pty = reg.acquire(`perf::mem-${i}`, "/tmp", BASH)
    unsubs.push(pty.onData(() => {}))
  }
  await sleep(2000)
  for (let i = 0; i < 10; i++)
    reg.get(`perf::mem-${i}`)?.write("seq -f 'line %g of simulated engine output padding' 1 6000\r")
  await sleep(5000)
  record("mem-per-tab-mb", (rssMb() - rss1) / 10, "MB")

  for (let i = 0; i < unsubs.length; i++) {
    unsubs[i]?.()
    unsubs[i] = undefined
  }
  unsubs = []
  Bun.gc(true)
  await sleep(300)
  Bun.gc(true)
  const heapHot = heapMb()
  reg.parkIdle(0, Date.now() + PARK_QUIET_MS + 1000)
  const parked: number[] = []
  for (let i = 0; i < 3; i++) {
    Bun.gc(true)
    await sleep(600)
    Bun.gc(true)
    parked.push(heapMb())
  }
  const heapParked = median(parked)
  const grown = heapHot - heapBase
  if (grown < 5) throw new Error(`park probe: tab heap growth too small to measure (${grown.toFixed(1)}MB)`)
  record("park-heap-reclaim-pct-min", ((heapHot - heapParked) / grown) * 100, "%")
}

const keys = ["perf::warmup", "perf::spawn", "perf::wake", ...Array.from({ length: 10 }, (_, i) => `perf::mem-${i}`)]
const { getSharedPtyClient } = await import("../src/tui/panes/terminal/pty-hosted-client.ts")
const { defaultPtyHostPidPath } = await import("@sma1lboy/rove-daemon/daemon/infra/paths.ts")
const { readPidFile } = await import("@sma1lboy/rove-daemon/daemon/runtime/socket-guard.ts")
const { isProcessAlive } = await import("@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts")
const client = await getSharedPtyClient().catch(() => null)
if (client) {
  await Promise.all(keys.map((key) => client.request("pty.kill", { key }).catch(() => {})))
  client.close()
}
for (const key of keys) reg.release(key)
const hostPid = await readPidFile(defaultPtyHostPidPath()).catch(() => null)
for (let i = 0; i < 100 && hostPid !== null && hostPid !== process.pid && isProcessAlive(hostPid); i++) await sleep(100)
if (hostPid !== null && hostPid !== process.pid && isProcessAlive(hostPid)) {
  try {
    process.kill(hostPid, "SIGTERM")
  } catch {}
}

if (!FAST) {
  const t0 = performance.now()
  const proc = Bun.spawnSync(["bun", "run", "scripts/compile.ts"], { cwd: PKG_ROOT, stdout: "ignore", stderr: "pipe" })
  if (proc.exitCode !== 0) throw new Error(`compile smoke failed:\n${proc.stderr.toString().slice(-800)}`)
  record("binary-compile-ms", performance.now() - t0, "ms")
  const bin = join(PKG_ROOT, "release-bin/rove")
  record("binary-size-mb", statSync(bin).size / 1048576, "MB")
  const smoke = Bun.spawnSync([bin, "--version"], { stdout: "ignore", stderr: "pipe" })
  if (smoke.exitCode !== 0) throw new Error(`compiled binary won't start:\n${smoke.stderr.toString().slice(-800)}`)
}

if (JSON_MODE) {
  console.log(JSON.stringify({ golden: GOLDEN, fast: FAST, results }, null, 2))
} else {
  console.log(`rove perf-golden${FAST ? " (--fast: binary metrics skipped)" : ""}`)
  for (const r of results) {
    const bound = r.metric.endsWith("-min") ? `≥${r.ceiling}` : `≤${r.ceiling}`
    console.log(
      `  ${r.ok ? "ok  " : "FAIL"}  ${r.metric.padEnd(26)} ${String(r.value).padStart(9)} ${r.unit}  (golden ${bound}${r.unit})`,
    )
  }
}
process.exit(results.every((r) => r.ok) ? 0 : 1)
