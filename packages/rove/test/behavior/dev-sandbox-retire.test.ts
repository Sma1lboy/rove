import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { sandboxChildEnv } from "../../scripts/dev-sandbox-env.ts"
import { type BehaviorEnv, makeBehaviorEnv, makeScratchRepo, runRove } from "./harness.ts"

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..")

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe("a dev:sandbox started from a task (behavior)", () => {
  let parent: BehaviorEnv
  let repo: string
  let sandboxRoot: string

  beforeEach(async () => {
    parent = await makeBehaviorEnv()
    repo = await makeScratchRepo(parent)
    sandboxRoot = await mkdtemp(join(tmpdir(), "rove-sbx-"))
  }, 30_000)

  afterEach(async () => {
    spawnSync("bun", ["run", "scripts/dev-sandbox.ts", "reset"], {
      cwd: PKG_ROOT,
      env: sandboxEnv(""),
      timeout: 30_000,
    })
    await parent.dispose()
    await rm(sandboxRoot, { recursive: true, force: true })
  })

  const sandboxEnv = (taskId: string): NodeJS.ProcessEnv => ({
    ...parent.env,
    ROVE_TASK_ID: taskId,
    ROVE_SANDBOX_HOME_DIR: join(sandboxRoot, "home"),
    ROVE_SANDBOX_WATCH_MS: "300",
  })

  it("ends its daemon, PTY host and engine once that task is deleted", async () => {
    const owner = runRove(["api", "add", "--repo", repo, "--prompt", "start a sandbox"], parent)
    expect(owner.code, owner.stderr).toBe(0)
    const ownerId = (JSON.parse(owner.stdout) as { taskId: string }).taskId

    const marker = String(90_000 + Math.floor(Math.random() * 9_000))
    const started = spawnSync(
      "bun",
      ["run", "scripts/dev-sandbox.ts", "run", "api", "add", "--repo", repo, "--start", "--command", `sleep ${marker}`],
      { cwd: PKG_ROOT, env: sandboxEnv(ownerId), encoding: "utf8", timeout: 60_000 },
    )
    expect(started.status, started.stderr).toBe(0)

    const pids = await sandboxPids(marker)

    const deleted = runRove(["api", "delete", "--task-id", ownerId, "--force", "--wait"], parent)
    expect(deleted.code, deleted.stderr).toBe(0)

    await expectAllGone(pids)
  }, 90_000)

  it("ends everything once the checkout it runs from is removed", async () => {
    const checkout = join(sandboxRoot, "checkout")
    await mkdir(checkout)
    const home = join(sandboxRoot, "home")
    const env = sandboxChildEnv(home, parent.env, { ROVE_SANDBOX_CODE_DIR: checkout, ROVE_SANDBOX_WATCH_MS: "300" })
    const marker = String(90_000 + Math.floor(Math.random() * 9_000))
    const started = spawnSync(
      "bun",
      [
        "--conditions=browser",
        "src/cli/rove.ts",
        "api",
        "add",
        "--repo",
        repo,
        "--start",
        "--command",
        `sleep ${marker}`,
      ],
      { cwd: PKG_ROOT, env, encoding: "utf8", timeout: 60_000 },
    )
    expect(started.status, started.stderr).toBe(0)
    const pids = await sandboxPids(marker)

    await rm(checkout, { recursive: true })

    await expectAllGone(pids)
  }, 90_000)

  async function sandboxPids(marker: string): Promise<number[]> {
    const runtime = join(sandboxRoot, "home", ".rove")
    const daemon = Number(readFileSync(join(runtime, "daemon.pid"), "utf8"))
    const pty = Number(readFileSync(join(runtime, "pty.pid"), "utf8"))
    const engines = await vi.waitFor(
      () => {
        const found = spawnSync("pgrep", ["-f", `sleep ${marker}`], { encoding: "utf8" }).stdout.trim()
        expect(found).not.toBe("")
        return found.split("\n").map(Number)
      },
      { timeout: 10_000, interval: 200 },
    )
    const pids = [daemon, pty, ...engines]
    expect(pids.every(alive)).toBe(true)
    return pids
  }

  async function expectAllGone(pids: readonly number[]): Promise<void> {
    await vi.waitFor(() => expect(pids.filter(alive)).toEqual([]), { timeout: 15_000, interval: 200 })
  }
})
