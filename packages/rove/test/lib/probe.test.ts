import { spawn } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { probe } from "@sma1lboy/rove-core/lib/node/process/probe.ts"
import { describe, expect, it, vi } from "vitest"
import { corePath } from "../core-package.ts"

function stuckCli(): { bin: string; pids: () => number[] } {
  const dir = mkdtempSync(join(tmpdir(), "rove-probe-"))
  const bin = join(dir, "stuck")
  const file = join(dir, "pids")
  writeFileSync(bin, `#!/bin/sh\ntrap '' TERM INT HUP\nsleep 60 &\necho "$$ $!" > '${file}.tmp'\nmv '${file}.tmp' '${file}'\nwait\n`)
  chmodSync(bin, 0o755)
  return { bin, pids: () => (existsSync(file) ? readFileSync(file, "utf8").trim().split(" ").map(Number) : []) }
}

const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function expectAllGone(pids: readonly number[]): Promise<void> {
  try {
    await vi.waitFor(() => expect(pids.filter(running)).toEqual([]), { timeout: 3_000 })
  } finally {
    for (const pid of pids.filter(running)) process.kill(pid, "SIGKILL")
  }
}

describe.skipIf(process.platform === "win32")("probe", () => {
  it.each([
    ["is stopped with SIGTERM", ""],
    ["calls process.exit", "process.stdin.once('end', () => process.exit(0)).resume();"],
  ])("ends the command and its children when the host %s", async (_how, onEnd) => {
    const cli = stuckCli()
    const module = JSON.stringify(corePath("lib/node/process/probe.ts"))
    const script = `import { probe } from ${module}; ${onEnd} void probe(${JSON.stringify(cli.bin)}, [], 60_000)`
    const host = spawn("bun", ["-e", script], { stdio: ["pipe", "ignore", "inherit"] })
    const exited = new Promise((resolve) => host.once("exit", (code, signal) => resolve(signal ?? code)))
    await vi.waitFor(() => expect(cli.pids()).toHaveLength(2), { timeout: 5_000 })
    if (onEnd) host.stdin.end()
    else host.kill("SIGTERM")
    expect(await exited).toBe(onEnd ? 0 : "SIGTERM")
    await expectAllGone(cli.pids())
  })

  it.each([
    ["once", "before"],
    ["on", "before"],
    ["once", "after"],
    ["on", "after"],
  ])("lets a host that handles SIGTERM with %s, registered %s the probe, finish its shutdown", async (method, order) => {
    const cli = stuckCli()
    const module = JSON.stringify(corePath("lib/node/process/probe.ts"))
    const listen = `process.${method}("SIGTERM", () => setTimeout(() => process.exit(7), 200));`
    const start = `void probe(${JSON.stringify(cli.bin)}, [], 60_000);`
    const script = `import { probe } from ${module}; ${order === "before" ? listen + start : start + listen}`
    const host = spawn("bun", ["-e", script], { stdio: ["ignore", "ignore", "inherit"] })
    const exited = new Promise((resolve) => host.once("exit", (code, signal) => resolve(signal ?? code)))
    await vi.waitFor(() => expect(cli.pids()).toHaveLength(2), { timeout: 5_000 })
    host.kill("SIGTERM")
    expect(await exited).toBe(7)
    await expectAllGone(cli.pids())
  })

  it("ends a command that ignores SIGTERM at the timeout", async () => {
    const cli = stuckCli()
    expect(await probe(cli.bin, [], 500)).toEqual({ code: null, stdout: "" })
    await expectAllGone(cli.pids())
  })
})
