/** @jsxImportSource @opentui/react */

import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test"
import { spawnSync } from "node:child_process"
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import { encodeCwd } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import * as detection from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { engineTabArgv } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import type { EngineTab, TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useState } from "react"
import type { QuickTaskResult } from "../../src/tui-react/component/quick-task-composer"
import { useT } from "../../src/tui-react/i18n"
import { useDialog } from "../../src/tui-react/ui/dialog"
import type { ChildSpawnRequest } from "../../src/tui-react/workspace/handoff/quick-fork"
import { useTabDialogs } from "../../src/tui-react/workspace/tabs/hooks/use-tab-dialogs"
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

function tabs(extra: Partial<EngineTab> = {}): TabsState {
  return {
    tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "claude", ...extra }],
    activeId: "tab-1",
    nextOrdinal: 2,
  }
}

interface Captured {
  updates: TabsState[]
  spawns: ChildSpawnRequest[]
  errors: string[]
  forks: { repo: string; result: QuickTaskResult }[]
  restarts: number
  switchTask: () => void
  continueChat: () => void
  quickFork: () => void
}

function Driver(props: { state: TabsState; captured: Captured; dead?: boolean }) {
  const dialog = useDialog()
  const t = useT()
  const [taskId, setTaskId] = useState("task-under-test")
  props.captured.switchTask = () => setTaskId((id) => (id === "away" ? "task-under-test" : "away"))
  const api = useTabDialogs({
    dialog,
    t,
    state: props.state,
    active: props.state.tabs[0]!,
    vendor: "claude",
    taskId,
    worktree,
    liveTitles: new Map(),
    update: (next) => props.captured.updates.push(next),
    pinSession: (s) => s,
    onSpawnChild: (request) => props.captured.spawns.push(request),
    onQuickFork: (r, result) => props.captured.forks.push({ repo: r, result }),
    notifyError: (title) => props.captured.errors.push(title),
    sourceDead: () => props.dead === true,
    restartActive: () => {
      props.captured.restarts++
    },
  })
  props.captured.continueChat = api.requestContinue
  props.captured.quickFork = api.requestQuickFork
  return api.resumeLabel ? <text onMouseUp={api.requestContinue}>{api.resumeLabel}</text> : null
}

async function mountFlow(state: TabsState, options: { dead?: boolean; height?: number } = {}) {
  const captured: Captured = {
    updates: [],
    spawns: [],
    errors: [],
    forks: [],
    restarts: 0,
    switchTask: () => {},
    continueChat: () => {},
    quickFork: () => {},
  }
  const handle = await renderComponent(<Driver state={state} captured={captured} dead={options.dead} />, {
    providers: { dialog: true, notifications: true },
    ...(options.height ? { width: 80, height: options.height } : {}),
  })
  return { ...handle, captured }
}

describe("continue and quick-fork dispatch", () => {
  test("leaving the source during engine discovery discards the request even after returning", async () => {
    const deferred = Promise.withResolvers<readonly string[]>()
    const detect = spyOn(detection, "availableEngineIds").mockReturnValue(deferred.promise)
    try {
      const { frame, captured } = await mountFlow(tabs())
      act(() => captured.continueChat())
      await waitForFrameText(frame, "Preparing session")
      act(() => captured.switchTask())
      act(() => captured.switchTask())
      await act(async () => deferred.resolve(["claude"]))
      expect(await frame()).not.toContain("Continue in another engine")
      expect(await frame()).not.toContain("Preparing session")
      expect(captured.spawns).toHaveLength(0)
    } finally {
      detect.mockRestore()
    }
  })

  test("escape puts a fork away without dispatching it, and the text is there next time", async () => {
    const { frame, mockInput, captured } = await mountFlow(tabs())
    act(() => captured.quickFork())
    await waitForFrameText(frame, "Fork")
    await act(async () => mockInput.typeText("finish me later"))
    act(() => mockInput.pressEscape())
    await waitFor(async () => !(await frame()).includes("Fork"))
    act(() => captured.quickFork())
    expect(await waitForFrameText(frame, "Fork")).toContain("finish me later")
    expect(captured.forks).toHaveLength(0)
  })

  test("continue forks through a wrapper preset's LIVE engine (issue: claudecpa)", async () => {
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
      act(() => captured.continueChat())
      await waitForFrameText(frame, "Continue in another engine")
      await waitForFrameText(frame, "full history")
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

  test("quick-fork opens the QuickTaskComposer; submit reaches onQuickFork", async () => {
    const { frame, mockInput, captured } = await mountFlow(tabs())
    act(() => captured.quickFork())
    await waitForFrameText(frame, "Fork")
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

  test("a fork opens on the model and effort of the conversation it leaves, and carries a change", async () => {
    const { frame, mockInput, captured } = await mountFlow(tabs({ model: "opus", modelEffort: "low" }))
    act(() => captured.quickFork())
    await waitForFrameText(frame, "opus")
    await act(async () => mockInput.typeText("go"))
    act(() => mockInput.pressTab({ shift: true }))
    act(() => mockInput.pressTab({ shift: true }))
    act(() => mockInput.pressArrow("right"))
    act(() => mockInput.pressEnter())
    await settle()
    expect(captured.forks[0]!.result).toMatchObject({ prompt: "go", model: "opus", modelEffort: "medium" })
  })

  test("in a 35-row window the open model list pushes nothing over the fork's keys", async () => {
    const { frame, mockInput, captured } = await mountFlow(tabs(), { height: 35 })
    act(() => captured.quickFork())
    await waitForFrameText(frame, "Fork")
    for (let i = 0; i < 3; i++) act(() => mockInput.pressTab())
    await settle()
    const out = await waitForFrameText(frame, "MODEL")
    expect(out.replace(/\s+/g, " ")).toContain("enter create · tab fields · ctrl+e engine")
    expect(out).toContain("[ Fork ]")
    expect(out).toContain("engine default")
  })
})

describe("continue in another engine: where the handoff lands", () => {
  async function editOtherEngine(dead: boolean) {
    const projectDir = path.join(process.env.CLAUDE_CONFIG_DIR as string, "projects", encodeCwd(worktree))
    fs.mkdirSync(projectDir, { recursive: true })
    fs.writeFileSync(path.join(projectDir, "s1.jsonl"), "{}\n")
    const view = await mountFlow(tabs({ sessionId: "s1", spawned: true }), { dead })
    const { frame, mockInput, captured } = view
    act(() => captured.continueChat())
    await waitForFrameText(frame, "Continue in another engine")
    for (let i = 0; i < 24 && !(await frame()).includes("▸ otherbot"); i++) {
      act(() => mockInput.pressArrow("right"))
      await settle(20)
    }
    expect(await frame()).toContain("▸ otherbot")
    await waitForFrameText(frame, "Send handoff")
    expect(await frame()).toContain(dead ? "replace exited engine" : "child session")
    expect(captured.spawns).toHaveLength(0)
    expect(captured.updates).toHaveLength(0)
    act(() => mockInput.pressTab())
    await act(async () => mockInput.typeText("Review only. "))
    expect(await frame()).toContain("Review only.")
    return view
  }

  async function pickOtherEngine(dead: boolean) {
    const { captured, mockInput } = await editOtherEngine(dead)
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

  test("a paused handoff is only offered at its source, resumes explicitly, and is still offered after escape", async () => {
    await withOtherBot(async () => {
      const { frame, mockInput, mockMouse, captured } = await editOtherEngine(false)
      await act(async () => {
        await mockMouse.click(0, 0)
      })
      await waitForFrameText(frame, "Resume handoff")
      expect(await frame()).not.toContain("Review only.")
      act(() => captured.switchTask())
      expect(await frame()).not.toContain("Resume handoff")
      act(() => captured.switchTask())
      expect(await frame()).toContain("Resume handoff")
      expect(await frame()).not.toContain("Send handoff")
      await act(async () => {
        await mockMouse.click(1, 0)
      })
      await waitForFrameText(frame, "Review only.")
      expect(await frame()).toContain("▸ otherbot")
      act(() => mockInput.pressEscape())
      await waitFor(async () => !(await frame()).includes("Send handoff"))
      expect(await waitForFrameText(frame, "Resume handoff")).not.toContain("Review only.")
      expect(captured.spawns).toHaveLength(0)
    })
  })

  test("switching away keeps a draft through return until the user sends it once", async () => {
    await withOtherBot(async () => {
      const { frame, mockInput, captured } = await editOtherEngine(false)
      await act(async () => captured.switchTask())
      expect(await frame()).not.toContain("Resume handoff")
      act(() => captured.switchTask())
      await waitForFrameText(frame, "Resume handoff")
      expect(await frame()).not.toContain("Send handoff")
      act(() => captured.continueChat())
      await waitForFrameText(frame, "Review only.")
      await act(async () => mockInput.pressEnter())
      expect(captured.spawns).toHaveLength(1)
      expect(captured.spawns[0]?.prompt).toContain("Review only.")
      expect(await frame()).not.toContain("Resume handoff")
    })
  })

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
      expect(tab.initialPrompt).toContain("Review only. Continue the work from a previous")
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
      expect(captured.spawns[0]).toMatchObject({
        parentTaskId: "task-under-test",
        vendor: "otherbot",
        pins: { model: "", modelEffort: "" },
      })
      expect(captured.spawns[0]?.prompt).toContain("Review only. Continue the work from a previous")
    })
  })
})
