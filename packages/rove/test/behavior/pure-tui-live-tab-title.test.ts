import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { Terminal } from "@xterm/headless"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { SIDEBAR_WIDTH } from "../../src/tui/panes/sidebar/view-core.ts"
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

const COLS = 140
const ROWS = 40
const LIVE = "LIVEX"
const STALE = "STALEX"

async function poll(predicate: () => boolean | Promise<boolean>, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

describe.skipIf(!nodePty)("Pure TUI sidebar shows an unselected task's live tab title (behavior)", () => {
  let env: BehaviorEnv
  let repo: string
  let statePath: string
  let taskA: string
  let taskB: string
  let liveTitleB = ""
  const branchA = "rove/pin-a"
  const branchB = "rove/pin-b"

  const readState = async (): Promise<Record<string, unknown>> =>
    JSON.parse(await readFile(statePath, "utf8")) as Record<string, unknown>

  beforeAll(async () => {
    env = await makeBehaviorEnv()

    await writeFile(
      join(env.bin, "claude"),
      `#!/bin/sh\nprintf '\\033]0;${LIVE}-%s\\007' "$(basename "$PWD")"\necho "fake-claude ready $*"\nwhile :; do read -r _ignored || sleep 600; done\n`,
    )
    await chmod(join(env.bin, "claude"), 0o755)

    repo = await makeScratchRepo(env)
    const stateDir = join(env.home, ".config", "rove")
    await mkdir(stateDir, { recursive: true })
    statePath = join(stateDir, "state.json")
    await writeFile(statePath, JSON.stringify({ onboarded: true, onboardedPrimer: true }))

    const addTask = (branch: string): string => {
      const add = runRove(["api", "add", "--repo", repo, "--branch", branch, "--prompt", "hello"], env)
      expect(add.code, add.stderr).toBe(0)
      return (JSON.parse(add.stdout) as { task: { id: string } }).task.id
    }
    taskA = addTask(branchA)
    taskB = addTask(branchB)

    const active = runRove(["api", "set-active", "--task-id", taskA], env)
    expect(active.code, active.stderr).toBe(0)

    await poll(() => {
      const sessions = JSON.parse(runRove(["api", "pty-list"], env).stdout) as {
        sessions?: { key: string; alive?: boolean; title?: string }[]
      }
      return (
        sessions.sessions?.some((s) => s.key === `${taskB}::tab-1` && s.alive && s.title?.startsWith(LIVE) === true) ===
        true
      )
    }, 30_000)
    const listed = JSON.parse(runRove(["api", "pty-list"], env).stdout) as {
      sessions?: { key: string; title?: string }[]
    }
    liveTitleB = listed.sessions?.find((s) => s.key === `${taskB}::tab-1`)?.title ?? ""
    expect(
      liveTitleB,
      "the pty host never observed the engine's OSC title — the test cannot say anything about the sidebar",
    ).toContain(LIVE)
  }, 180_000)

  afterAll(async () => {
    await env.dispose()
  })

  it("names B's row by its live title, though nobody opened it", async () => {
    const key = `terminalTabs.${taskB}`

    const state = await readState()
    const snapshot = state[key] as { tabs: { id: string; lastTitle?: string | null }[] }
    expect(snapshot?.tabs?.[0]?.id, "B's snapshot never listed tab-1").toBe("tab-1")
    await applyTabOps(env, taskB, [{ op: "patch", id: "tab-1", set: { lastTitle: STALE } }])

    const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true })
    const { VITEST, NODE_ENV, BUN_TEST, ...tuiEnv } = env.env as Record<string, string>
    const child = nodePty!.spawn("bun", [DIST_ROVE_CLI], { cols: COLS, rows: ROWS, cwd: repo, env: tuiEnv })
    const data = child.onData((chunk: string) => term.write(chunk))
    const screen = (): string[] =>
      Array.from({ length: ROWS }, (_, y) => term.buffer.active.getLine(y)?.translateToString(true) ?? "")
    const head = liveTitleB.slice(0, 12)
    const bRows = (): string[] =>
      screen()
        .map((line) => line.slice(0, SIDEBAR_WIDTH))
        .filter((line) => line.includes(head))

    try {
      await poll(() => bRows().length > 0, 30_000)

      const row = bRows()[0] ?? ""
      expect(row, "B's task row never showed the live session title").toContain(head)
      const rail = screen().map((line) => line.slice(0, SIDEBAR_WIDTH))
      expect(rail.join("\n"), "the rail is still rendering the frozen recording").not.toContain(STALE)

      const parked = (await readState())[key] as { tabs?: { lastTitle?: string | null }[] }
      expect(
        parked?.tabs?.[0]?.lastTitle,
        "B's TerminalTabs mounted after all — the assertions above prove nothing about the sidebar",
      ).toBe(STALE)
    } finally {
      data.dispose()
      await closeTui(child)
    }
  }, 120_000)
})
