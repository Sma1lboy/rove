import { execSync, spawn } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  formatPrecheckSkip,
  precheckPassed,
  runAutomationPrecheck,
  tail,
  withWatchdog,
} from "@sma1lboy/rove-daemon/daemon/automations/automation-precheck.ts"
import { describe, expect, it, vi } from "vitest"

const CWD = process.cwd()

describe("tail", () => {
  it("decodes a multi-byte char split across two chunks without mojibake", () => {
    const bytes = Buffer.from("🚀 café 中文", "utf8")
    const first = bytes.subarray(0, 2)
    const second = bytes.subarray(2)
    expect(tail([first, second])).toBe("🚀 café 中文")
    expect(tail([first, second])).not.toContain("�")
  })

  it("caps to the last 4000 code points without halving a surrogate pair", () => {
    const capped = tail([Buffer.from("🚀".repeat(4001), "utf8")])
    expect(Array.from(capped)).toHaveLength(4000)
    expect(capped).not.toContain("�")
    expect([...capped].every((point) => point === "🚀")).toBe(true)
  })
})

describe("runAutomationPrecheck", () => {
  it("reports exit 0 as a pass", async () => {
    const result = await runAutomationPrecheck({ command: "exit 0", timeoutSeconds: 10 }, CWD)
    expect(result.exitCode).toBe(0)
    expect(precheckPassed(result)).toBe(true)
  })

  it("reports a non-zero exit as a skip", async () => {
    const result = await runAutomationPrecheck({ command: "exit 7", timeoutSeconds: 10 }, CWD)
    expect(result.exitCode).toBe(7)
    expect(precheckPassed(result)).toBe(false)
    expect(formatPrecheckSkip(result)).toMatch(/exited 7/)
  })

  it("returns as soon as the command exits under an interactive bash, not after the watchdog sleep", async () => {
    const result = await runAutomationPrecheck({ command: "exit 0", timeoutSeconds: 10 }, CWD, "/bin/bash")
    expect(result.timedOut).toBe(false)
    expect(result.exitCode).toBe(0)
    expect(result.durationMs).toBeLessThan(4000)
  })

  it("fails closed on a timeout rather than letting the run proceed", async () => {
    const result = await runAutomationPrecheck({ command: "sleep 5", timeoutSeconds: 1 }, CWD)
    expect(result.timedOut).toBe(true)
    expect(precheckPassed(result)).toBe(false)
    expect(formatPrecheckSkip(result)).toMatch(/timed out/)
  })

  it("names a missing working directory instead of blaming the shell", async () => {
    const result = await runAutomationPrecheck({ command: "exit 0", timeoutSeconds: 10 }, "/definitely/not/a/real/path")
    expect(result.exitCode).toBeNull()
    expect(result.stderr).toMatch(/working directory does not exist/)
    expect(result.stderr).not.toMatch(/ENOENT/)
    expect(precheckPassed(result)).toBe(false)
  })

  it("spawns the shell with -ilc, the same interactive login form engine tabs use", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-precheck-spy-"))
    const spy = join(dir, "spy.sh")
    const argsFile = join(dir, "args")
    writeFileSync(spy, `#!/bin/sh\n: > "${argsFile}"\nfor a in "$@"; do echo "$a" >> "${argsFile}"; done\nexit 0\n`)
    chmodSync(spy, 0o755)
    const result = await runAutomationPrecheck({ command: "true", timeoutSeconds: 10 }, CWD, spy)
    expect(result.exitCode).toBe(0)
    const argv = readFileSync(argsFile, "utf8")
    expect(argv.startsWith("-ilc\n")).toBe(true)
    expect(argv.trimEnd().endsWith("\ntrue")).toBe(true)
  })

  it("truncates runaway output instead of buffering it all", async () => {
    const result = await runAutomationPrecheck(
      { command: "for i in $(seq 1 5000); do echo 0123456789012345678901234567890123456789; done", timeoutSeconds: 20 },
      CWD,
    )
    expect(result.stdout.length).toBeLessThanOrEqual(4000)
  })
})

describe("orphan containment", () => {
  const sleepersFor = (marker: string): number =>
    Number(execSync(`pgrep -fx 'sleep ${marker}' | wc -l`).toString().trim())

  it.skipIf(process.platform === "win32")(
    "a timeout kills the command's children, not just the shell",
    async () => {
      const marker = "24771"
      const result = await runAutomationPrecheck(
        { command: `sleep ${marker} & sleep ${marker} | cat`, timeoutSeconds: 3 },
        CWD,
      )
      expect(result.timedOut).toBe(true)
      await vi.waitFor(() => expect(sleepersFor(marker)).toBe(0))
      execSync(`pkill -fx 'sleep ${marker}' || true`)
    },
    20_000,
  )

  it.skipIf(process.platform === "win32")(
    "the wrapped command bounds itself with no one watching",
    async () => {
      const marker = "24772"
      const child = spawn("/bin/sh", ["-c", withWatchdog(`sleep ${marker}`, 3)], {
        detached: true,
        stdio: "ignore",
      })
      child.unref()
      try {
        await vi.waitFor(() => expect(sleepersFor(marker)).toBe(1), { timeout: 10_000, interval: 100 })
        await vi.waitFor(() => expect(sleepersFor(marker)).toBe(0), { timeout: 15_000, interval: 250 })
      } finally {
        execSync(`pkill -fx 'sleep ${marker}' || true`)
      }
    },
    30_000,
  )
})
