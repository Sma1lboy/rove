import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Terminal } from "@xterm/headless"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { dotsGlyph, litDots } from "../../src/tui/lib/status-dots"
import { SIDEBAR_WIDTH } from "../../src/tui/panes/sidebar/view-core.ts"
import {
  type BehaviorEnv,
  DIST_ROVE_CLI,
  closeTui,
  loadNodePty,
  makeBehaviorEnv,
  makeScratchRepo,
  runRove,
} from "./harness.ts"

const nodePty = await loadNodePty()

const COLS = 140
const ROWS = 40
const UNREAD = dotsGlyph(litDots("done", 0))
const seen = (row: string): boolean => row.trim() !== "" && !/[\u2801-\u28ff]/.test(row)

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function poll(predicate: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

describe.skipIf(!nodePty)("Pure TUI unread lamp across a restart (behavior)", () => {
  let env: BehaviorEnv
  let repo: string
  let taskId: string
  let otherId: string
  let label: string
  let lastTuiPid = 0

  async function withTui<T>(run: (screen: () => string[]) => Promise<T>): Promise<T> {
    const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true })
    const { VITEST, NODE_ENV, BUN_TEST, ...tuiEnv } = env.env as Record<string, string>
    const child = nodePty!.spawn("bun", [DIST_ROVE_CLI], { cols: COLS, rows: ROWS, cwd: repo, env: tuiEnv })
    lastTuiPid = child.pid
    const data = child.onData((chunk: string) => term.write(chunk))
    try {
      return await run(() =>
        Array.from({ length: ROWS }, (_, y) => term.buffer.active.getLine(y)?.translateToString(true) ?? ""),
      )
    } finally {
      data.dispose()
      await closeTui(child)
    }
  }

  function taskRow(lines: readonly string[]): string {
    return lines.map((line) => line.slice(0, SIDEBAR_WIDTH)).find((line) => line.includes(label)) ?? ""
  }

  beforeAll(async () => {
    env = await makeBehaviorEnv()
    repo = await makeScratchRepo(env)
    const stateDir = join(env.home, ".config", "rove")
    await mkdir(stateDir, { recursive: true })
    await writeFile(join(stateDir, "state.json"), JSON.stringify({ onboarded: true, onboardedPrimer: true }))

    const add = runRove(["api", "add", "--repo", repo, "--branch", "rove/pin", "--prompt", "hello pin"], env)
    expect(add.code, add.stderr).toBe(0)
    const added = JSON.parse(add.stdout) as { task: { id: string; title: string } }
    taskId = added.task.id
    label = added.task.title.slice(0, 10)
    const other = runRove(["api", "add", "--repo", repo, "--branch", "rove/other", "--prompt", "elsewhere"], env)
    expect(other.code, other.stderr).toBe(0)
    otherId = (JSON.parse(other.stdout) as { task: { id: string } }).task.id

    await poll(() => {
      const sessions = JSON.parse(runRove(["api", "pty-list"], env).stdout) as {
        sessions?: { key: string; alive?: boolean }[]
      }
      return sessions.sessions?.some((s) => s.key === `${taskId}::tab-1` && s.alive) === true
    }, 30_000)

    const active = runRove(["api", "set-active", "--task-id", taskId], env)
    expect(active.code, active.stderr).toBe(0)

    const hook = runRove(["hook", "turn-complete", "--engine", "claude-code-local"], {
      ...env,
      env: {
        ...env.env,
        ROVE_TASK_ID: taskId,
        ROVE_TAB_ID: "tab-1",
      },
    })
    expect(hook.code, hook.stderr).toBe(0)
  }, 120_000)

  afterAll(async () => {
    await env.dispose()
  })

  it("keeps a completion read after rove is restarted", async () => {
    await withTui(async (screen) => {
      await poll(() => screen().some((line) => line.includes("scratch-repo")), 30_000)
      expect(
        screen().some((line) => line.includes("scratch-repo")),
        "the rail never hydrated",
      ).toBe(true)
      await poll(() => seen(taskRow(screen())), 30_000)
      expect(seen(taskRow(screen())), "launch #1 never saw its read reach the daemon").toBe(true)
    })

    expect(alive(lastTuiPid), "launch #1 was still running before launch #2").toBe(false)

    const moved = runRove(["api", "set-active", "--task-id", otherId], env)
    expect(moved.code, moved.stderr).toBe(0)

    await withTui(async (screen) => {
      await poll(() => {
        const row = taskRow(screen())
        return seen(row) || row.includes(UNREAD)
      }, 30_000)
      const row = taskRow(screen())
      expect(row, "a completion already read came back unread after the restart").not.toContain(UNREAD)
      expect(seen(row), "A's row never received the daemon's activity").toBe(true)
    })
  }, 120_000)
})
