import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  type BehaviorEnv,
  DIST_ROVE_CLI,
  applyTabOps,
  closeTui,
  loadNodePty,
  makeBehaviorEnv,
  makeScratchRepo,
  runRove,
} from "./harness.ts"

const nodePty = await loadNodePty()

describe.skipIf(!nodePty)("Pure TUI adopts unregistered live sessions (behavior)", () => {
  let env: BehaviorEnv
  let repo: string
  let statePath: string
  let taskId: string

  const readState = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await readFile(statePath, "utf8")) as Record<string, unknown>

  beforeAll(async () => {
    env = await makeBehaviorEnv()
    repo = await makeScratchRepo(env)
    const stateDir = join(env.home, ".config", "rove")
    await mkdir(stateDir, { recursive: true })
    statePath = join(stateDir, "state.json")
    await writeFile(statePath, JSON.stringify({ onboarded: true, onboardedPrimer: true }))

    const add = runRove(["api", "add", "--repo", repo, "--prompt", "hello"], env)
    expect(add.code, add.stderr).toBe(0)
    taskId = (JSON.parse(add.stdout) as { task: { id: string } }).task.id
  }, 120_000)

  afterAll(async () => {
    await env.dispose()
  })

  it("writes the live session back into the tab snapshot the TUI renders from", async () => {
    const key = `terminalTabs.${taskId}`

    await vi.waitFor(
      () => {
        const sessions = JSON.parse(runRove(["api", "pty-list"], env).stdout) as {
          sessions?: { key: string; alive?: boolean }[]
        }
        expect(sessions.sessions).toContainEqual(expect.objectContaining({ key: `${taskId}::tab-1`, alive: true }))
      },
      { timeout: 30_000, interval: 250 },
    )

    const state = await readState()
    expect(state[key]).toBeDefined()
    await applyTabOps(env, taskId, [
      { op: "forget" },
      {
        op: "seed",
        state: { tabs: [{ kind: "engine", id: "tab-9", title: null, ordinal: 9 }], activeId: "tab-9", nextOrdinal: 10 },
      },
    ])

    const { VITEST, NODE_ENV, BUN_TEST, ...tuiEnv } = env.env as Record<string, string>
    const child = nodePty!.spawn("bun", [DIST_ROVE_CLI], {
      cols: 140,
      rows: 40,
      cwd: repo,
      env: tuiEnv,
    })
    try {
      await vi.waitFor(
        async () => {
          const adopted = (await readState())[key] as { tabs?: { id: string }[] } | undefined
          expect(adopted?.tabs?.map((tab) => tab.id)).toContain("tab-1")
        },
        { timeout: 30_000, interval: 500 },
      )
    } finally {
      await closeTui(child)
    }
  }, 90_000)
})
