/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { encodeCwd } from "@sma1lboy/rove-core/engine/claude-code-local/history.ts"
import { type EngineTab, type TabsState, engineTabArgv } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { QuickTaskResult } from "../../src/tui-react/component/quick-task-composer"
import { useT } from "../../src/tui-react/i18n"
import { useDialog } from "../../src/tui-react/ui/dialog"
import type { ChildSpawnRequest } from "../../src/tui-react/workspace/quick-fork"
import { type NewChatPreset, useTabDialogs } from "../../src/tui-react/workspace/use-tab-dialogs"
import { getDefaultPtyRegistry } from "../../src/tui/panes/terminal/registry"
import { act, renderComponent, settle, waitForFrameText } from "./harness"

let root: string
let repo: string
let worktree: string
const savedEnv: Record<string, string | undefined> = {}
const ENV_KEYS = ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "ROVE_HOME_DIR"] as const

function git(cwd: string, ...args: string[]): void {
  const out = spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd, encoding: "utf-8" })
  if (out.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${out.stderr}`)
}

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  { timeout = 2000, interval = 50 }: { timeout?: number; interval?: number } = {},
): Promise<void> {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  throw new Error(`waitFor timed out after ${timeout}ms`)
}

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rove-new-chat-flow-")))
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k]
  process.env.CLAUDE_CONFIG_DIR = path.join(root, "claude-config")
  process.env.CODEX_HOME = path.join(root, "codex-home")
  process.env.ROVE_HOME_DIR = path.join(root, "rove-home")
  fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true })
  fs.mkdirSync(process.env.CODEX_HOME, { recursive: true })
  fs.mkdirSync(process.env.ROVE_HOME_DIR, { recursive: true })
  repo = path.join(root, "repo")
  worktree = path.join(root, "wt")
  fs.mkdirSync(repo)
  git(repo, "init", "-b", "main")
  git(repo, "commit", "--allow-empty", "-m", "init")
  git(repo, "worktree", "add", "-b", "rove/parent", worktree)
})

afterAll(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]
    else process.env[k] = savedEnv[k]
  }
  fs.rmSync(root, { recursive: true, force: true })
})

function tabs(extra: { sessionId?: string; spawned?: true } = {}): TabsState {
  return {
    tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "claude", ...extra }],
    activeId: "tab-1",
    nextOrdinal: 2,
  }
}

interface Captured {
  updates: TabsState[]
  spawns: ChildSpawnRequest[]
  chosen: string[]
  errors: string[]
  forks: { repo: string; result: QuickTaskResult }[]
  restarts: number
  request: (preset?: NewChatPreset) => void
}

function Driver(props: { state: TabsState; captured: Captured; dead?: boolean }) {
  const dialog = useDialog()
  const t = useT()
  const api = useTabDialogs({
    dialog,
    t,
    state: props.state,
    active: props.state.tabs[0]!,
    vendor: "claude",
    taskId: "task-under-test",
    worktree,
    liveTitles: new Map(),
    update: (next) => props.captured.updates.push(next),
    pinSession: (s) => s,
    activeLeafSize: () => null,
    onSpawnChild: (request) => props.captured.spawns.push(request),
    onChooseEngine: (vendor) => props.captured.chosen.push(vendor),
    onQuickFork: (r, result) => props.captured.forks.push({ repo: r, result }),
    notifyError: (title) => props.captured.errors.push(title),
    sourceDead: () => props.dead === true,
    restartActive: () => {
      props.captured.restarts++
    },
  })
  props.captured.request = api.requestNewChat
  return null
}

async function mountFlow(state: TabsState, options: { dead?: boolean } = {}) {
  const captured: Captured = {
    updates: [],
    spawns: [],
    chosen: [],
    errors: [],
    forks: [],
    restarts: 0,
    request: () => {},
  }
  const handle = await renderComponent(<Driver state={state} captured={captured} dead={options.dead} />, {
    providers: { dialog: true, notifications: true },
  })
  return { ...handle, captured }
}

describe("requestNewChat dispatch", () => {
  test("default combo spawns a child sharing the directory once the task's engine has started (old ctrl+e)", async () => {
    const { frame, mockInput, captured } = await mountFlow(tabs({ spawned: true }))
    act(() => captured.request())
    await waitForFrameText(frame, "New conversation")
    act(() => mockInput.pressEnter())
    await settle()
    await frame()
    expect(captured.spawns).toEqual([{ parentTaskId: "task-under-test", vendor: "claude" }])
    expect(captured.updates).toHaveLength(0)
    expect(captured.chosen).toHaveLength(0)
    expect(captured.errors).toHaveLength(0)
  })

  test("a task whose engine never started takes the pick as its own first conversation", async () => {
    const { frame, mockInput, captured } = await mountFlow(tabs())
    act(() => captured.request())
    await waitForFrameText(frame, "New conversation")
    act(() => mockInput.pressEnter())
    await settle()
    await frame()
    expect(captured.spawns).toHaveLength(0)
    expect(captured.updates).toHaveLength(1)
    expect(captured.updates[0]!.tabs).toHaveLength(1)
    expect(captured.updates[0]!.tabs[0]).toMatchObject({ kind: "engine", id: "tab-1", vendor: "claude" })
  })

  test("a task whose engine has a live PTY but no transcript yet still gets a child", async () => {
    const live = spyOn(getDefaultPtyRegistry(), "get").mockReturnValue({ killed: false } as never)
    try {
      const { frame, mockInput, captured } = await mountFlow(tabs())
      act(() => captured.request())
      await waitForFrameText(frame, "New conversation")
      act(() => mockInput.pressEnter())
      await settle()
      await frame()
      expect(captured.spawns).toEqual([{ parentTaskId: "task-under-test", vendor: "claude" }])
      expect(captured.updates).toHaveLength(0)
    } finally {
      live.mockRestore()
    }
  })

  test("tab+continue forks through a wrapper preset's LIVE engine (issue: claudecpa)", async () => {
    const projectDir = path.join(process.env.CLAUDE_CONFIG_DIR as string, "projects", encodeCwd(worktree))
    fs.mkdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, "wrapped.jsonl"), "{}\n")
    const statePath = path.join(process.env.ROVE_HOME_DIR as string, ".config", "rove", "state.json")
    fs.mkdirSync(path.dirname(statePath), { recursive: true })
    fs.writeFileSync(
      statePath,
      JSON.stringify({ customEngineIds: ["claudecpa"], "engineCommand.claudecpa": "claudecpa" }),
    )
    try {
      const { frame, mockInput, captured } = await mountFlow({
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "claudecpa", liveVendor: "claude" }],
        activeId: "tab-1",
        nextOrdinal: 2,
      })
      act(() => captured.request({ context: "continue" }))
      await waitForFrameText(frame, "continue this conversation")
      act(() => mockInput.pressEnter())
      await waitFor(() => captured.spawns.length > 0 || captured.errors.length > 0)
      expect(captured.errors).toHaveLength(0)

      expect(captured.updates).toHaveLength(0)
      const request = captured.spawns[0]!
      expect(request).toMatchObject({ parentTaskId: "task-under-test", vendor: "claudecpa" })
      const forked = request.tabs!.tabs[0]!
      expect(forked).toMatchObject({ kind: "engine", id: "tab-1", engineCommand: "claudecpa", vendor: "claude" })
      expect(engineTabArgv(forked as EngineTab, ["claudecpa"], false).slice(0, 4)).toEqual([
        "claudecpa",
        "--resume",
        "wrapped",
        "--fork-session",
      ])
    } finally {
      fs.rmSync(statePath, { force: true })
    }
  })

  test("fork+fresh opens the QuickTaskComposer; submit reaches onQuickFork", async () => {
    const { frame, mockInput, captured } = await mountFlow(tabs())
    act(() => captured.request({ destination: "fork" }))
    await waitForFrameText(frame, "fork a child session")
    act(() => mockInput.pressEnter())
    await waitForFrameText(frame, "Quick session")
    await act(async () => mockInput.typeText("ship the thing"))
    act(() => mockInput.pressEnter())
    await settle()
    await frame()
    expect(captured.forks).toHaveLength(1)
    expect(captured.forks[0]!.repo).toBe(repo)
    expect(captured.forks[0]!.result).toMatchObject({
      prompt: "ship the thing",
      vendor: "claude",
      baseRef: "rove/parent",
    })
  })

  test("fork+continue leads the child's first prompt with the handoff brief", async () => {
    const projectDir = path.join(process.env.CLAUDE_CONFIG_DIR as string, "projects", encodeCwd(worktree))
    fs.mkdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, "s1.jsonl"), "{}\n")

    const { frame, mockInput, captured } = await mountFlow(tabs({ sessionId: "s1" }))
    act(() => captured.request({ destination: "fork", context: "continue" }))
    await waitForFrameText(frame, "fork a child session")
    act(() => mockInput.pressEnter())
    await waitFor(async () => {
      const f = await frame()
      return f.includes("Quick session") || captured.errors.length > 0
    })
    expect(await frame()).toContain("Quick session")
    await act(async () => mockInput.typeText("keep going"))
    act(() => mockInput.pressEnter())
    await settle()
    await frame()
    expect(captured.forks).toHaveLength(1)
    const prompt = captured.forks[0]!.result.prompt
    expect(prompt).toContain("Continue the work from a previous")
    expect(prompt).toContain(path.join(projectDir, "s1.jsonl"))
    expect(prompt.endsWith("keep going")).toBe(true)
    expect(captured.errors).toHaveLength(0)
  })

  test("fork+continue with no conversation → refusal toast, composer never opens", async () => {
    const { frame, mockInput, captured } = await mountFlow({
      tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "codex" }],
      activeId: "tab-1",
      nextOrdinal: 2,
    })
    act(() => captured.request({ destination: "fork", context: "continue" }))
    await waitForFrameText(frame, "fork a child session")
    act(() => mockInput.pressEnter())
    await waitFor(() => captured.errors.length > 0)
    const after = await frame()
    expect(after).not.toContain("Quick session")
    expect(captured.errors).toEqual(["No conversation in this tab to fork yet"])
    expect(captured.forks).toHaveLength(0)
  })
})

describe("continue in another engine: where the handoff lands", () => {
  async function pickOtherEngine(dead: boolean) {
    const projectDir = path.join(process.env.CLAUDE_CONFIG_DIR as string, "projects", encodeCwd(worktree))
    fs.mkdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, "s1.jsonl"), "{}\n")
    const { frame, mockInput, captured } = await mountFlow(tabs({ sessionId: "s1", spawned: true }), { dead })
    act(() => captured.request({ context: "continue" }))
    await waitForFrameText(frame, "continue this conversation")
    for (let i = 0; i < 24 && !(await frame()).includes("▸ otherbot"); i++) {
      act(() => mockInput.pressArrow("right"))
      await settle(20)
    }
    expect(await frame()).toContain("▸ otherbot")
    act(() => mockInput.pressEnter())
    await waitFor(() => captured.updates.length > 0 || captured.spawns.length > 0 || captured.errors.length > 0)
    return captured
  }

  async function withOtherBot(run: () => Promise<void>) {
    const statePath = path.join(process.env.ROVE_HOME_DIR as string, ".config", "rove", "state.json")
    fs.mkdirSync(path.dirname(statePath), { recursive: true })
    fs.writeFileSync(statePath, JSON.stringify({ customEngineIds: ["otherbot"], "engineCommand.otherbot": "otherbot" }))
    try {
      await run()
    } finally {
      fs.rmSync(statePath, { force: true })
    }
  }

  test("a dead engine's tab is REPLACED in place: same tab id, fresh conversation on the brief, no child task", async () => {
    await withOtherBot(async () => {
      const captured = await pickOtherEngine(true)
      expect(captured.errors).toHaveLength(0)
      expect(captured.spawns).toHaveLength(0)
      expect(captured.updates).toHaveLength(1)
      const next = captured.updates[0]!
      expect(next.tabs).toHaveLength(1)
      const tab = next.tabs[0] as EngineTab
      expect(tab).toMatchObject({ kind: "engine", id: "tab-1", ordinal: 1, vendor: "otherbot" })
      expect(tab.initialPrompt).toContain("Continue the work from a previous")
      expect(tab.sessionId).toBeUndefined()
      expect(tab.spawned).toBeUndefined()
      expect(captured.restarts).toBe(1)
    })
  })

  test("a live engine's conversation still opens a child task and leaves the tab alone", async () => {
    await withOtherBot(async () => {
      const captured = await pickOtherEngine(false)
      expect(captured.errors).toHaveLength(0)
      expect(captured.updates).toHaveLength(0)
      expect(captured.restarts).toBe(0)
      expect(captured.spawns).toHaveLength(1)
      expect(captured.spawns[0]).toMatchObject({ parentTaskId: "task-under-test", vendor: "otherbot" })
      expect(captured.spawns[0]?.prompt).toContain("Continue the work from a previous")
    })
  })
})
