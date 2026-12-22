import { describe, expect, test } from "bun:test"
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { preferredPortFor, start } from "../src/shell/bridge"

describe("preferredPortFor", () => {
  test("derives a deterministic port in [47000, 48999] per profile key", () => {
    const a1 = preferredPortFor("/Users/demo/Library/Application Support/Rove")
    const a2 = preferredPortFor("/Users/demo/Library/Application Support/Rove")
    const b = preferredPortFor("/tmp/rove-sandbox-profile")
    expect(a1).toBe(a2)
    expect(a1).toBeGreaterThanOrEqual(47_000)
    expect(a1).toBeLessThan(49_000)
    expect(b).toBeGreaterThanOrEqual(47_000)
    expect(b).toBeLessThan(49_000)
    expect(a1).not.toBe(b)
  })
})

function fakeRove(): string {
  const bin = join(mkdtempSync(join(tmpdir(), "rove-bridge-")), "rove")
  const bridge = 'console.log("open: http://127.0.0.1:1/?pid=" + process.pid); setInterval(() => {}, 1000)'
  const launcher = `require("node:child_process").spawnSync(process.execPath, ["-e", ${JSON.stringify(bridge)}], { stdio: "inherit" })`
  writeFileSync(bin, `#!${process.execPath}\n${launcher}\n`)
  chmodSync(bin, 0o755)
  return bin
}

const pidIn = (text: string) => Number(/pid=(\d+)/.exec(text)?.[1])

async function gone(pid: number): Promise<boolean> {
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    await Bun.sleep(20)
  }
  process.kill(pid, "SIGKILL")
  return false
}

describe.skipIf(process.platform === "win32")("stopping the bridge", () => {
  test("stop() ends the bridge behind the launcher, not just the launcher", async () => {
    const started = await start({ bin: fakeRove() })
    started.stop()
    expect(await gone(pidIn(started.url))).toBe(true)
  })

  test("the app exiting without calling stop() still ends it", async () => {
    const script = `import { start } from ${JSON.stringify(join(import.meta.dir, "../src/shell/bridge.ts"))}
console.log((await start({ bin: ${JSON.stringify(fakeRove())} })).url)
process.exit(0)`
    const app = Bun.spawnSync([process.execPath, "-e", script])
    expect(await gone(pidIn(app.stdout.toString()))).toBe(true)
  })
})
