import { initialSplit, removeLeaf, splitActive } from "@sma1lboy/rove-core/tabs/split-core.ts"
import { engineTabArgv, engineTabSpawnFor, tabExitAction } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import { shellCommandLine, shellIdentityInput, shellSpawn } from "@sma1lboy/rove-core/tabs/terminal-tab-spawn.ts"
import { meaningfulAutoTitle, tabTitle } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import {
  type EngineTab,
  type TabsState,
  addTab,
  closeActiveTab,
  collapseSplit,
  cycleTab,
  findContentTab,
  hasEngineLeaf,
  initialTabs,
  isTabSplit,
  markTabSpawned,
  openCommandTab,
  openContentTab,
  openEditorTab,
  rehydrateTabs,
  renameActiveTab,
  selectTab,
  setTabAutoTitle,
  setTabSessionId,
  setTabSpawned,
  setTabSplit,
} from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { describe, expect, it } from "vitest"

describe("terminal tabs state", () => {
  it("addTab inserts after the active tab, focuses it, never reuses ids", () => {
    let s = addTab(initialTabs())
    s = cycleTab(s, -1)
    s = addTab(s)
    expect(s.tabs.map((t) => t.ordinal)).toEqual([1, 3, 2])
    expect(s.activeId).toBe("tab-3")
    const { state: closed } = closeActiveTab(s)
    const reAdded = addTab(closed)
    expect(reAdded.tabs.some((t) => t.id === "tab-3")).toBe(false)
    expect(reAdded.activeId).toBe("tab-4")
  })

  it("closeActiveTab focuses the left neighbor and refuses on the last tab", () => {
    const s = addTab(addTab(initialTabs()))
    const first = closeActiveTab(s)
    expect(first.closedId).toBe("tab-3")
    expect(first.state.activeId).toBe("tab-2")
    const second = closeActiveTab(first.state)
    expect(second.state.activeId).toBe("tab-1")
    const last = closeActiveTab(second.state)
    expect(last.closedId).toBeNull()
    expect(last.state).toBe(second.state)
  })

  it("closing the FIRST tab focuses the right neighbor", () => {
    let s = addTab(initialTabs())
    s = cycleTab(s, 1)
    expect(s.activeId).toBe("tab-1")
    const { state } = closeActiveTab(s)
    expect(state.activeId).toBe("tab-2")
  })

  it("cycleTab wraps both directions and is a no-op with one tab", () => {
    const s = addTab(initialTabs())
    expect(cycleTab(s, 1).activeId).toBe("tab-1")
    expect(cycleTab(s, -1).activeId).toBe("tab-1")
    expect(cycleTab(initialTabs(), 1).activeId).toBe("tab-1")
  })

  it("selectTab jumps straight to a clicked tab, ignores unknown/already-active (no-op churn guard)", () => {
    const s = addTab(addTab(initialTabs()))
    expect(selectTab(s, "tab-1").activeId).toBe("tab-1")
    expect(selectTab(s, "tab-99")).toBe(s)
    expect(selectTab(s, s.activeId)).toBe(s)
  })

  it("addTab carries an optional per-tab vendor override; plain new tabs have none", () => {
    const plain = addTab(initialTabs())
    expect(plain.tabs[1]).toMatchObject({ kind: "engine", vendor: undefined })
    const withEngine = addTab(initialTabs(), "codex")
    expect(withEngine.tabs[1]).toMatchObject({ kind: "engine", vendor: "codex" })
  })

  it("openCommandTab with a null label leaves the tab unnamed (live title names it)", () => {
    const s = openCommandTab(initialTabs(), ["/bin/zsh"], null)
    expect(s.tabs[1]).toMatchObject({ kind: "command", title: null, command: ["/bin/zsh"] })
    expect(s.activeId).toBe("tab-2")
  })

  it("openEditorTab reuses the single editor slot", () => {
    let s = openEditorTab(initialTabs(), ["nvim", "a.ts"], "a.ts")
    const editorId = s.activeId
    s = openEditorTab(s, ["nvim", "b.ts"], "b.ts")

    expect(s.tabs).toHaveLength(2)
    expect(s.activeId).toBe(editorId)
    expect(s.tabs[1]).toMatchObject({
      kind: "command",
      id: editorId,
      title: "b.ts",
      command: ["nvim", "b.ts"],
      purpose: "editor",
    })
  })

  it("the singleton editor slot does not replace a user-opened shell tab", () => {
    let s = openCommandTab(initialTabs(), ["/bin/zsh"], null)
    const shellId = s.activeId
    s = openEditorTab(s, ["nvim", "a.ts"], "a.ts")
    s = openEditorTab(s, ["nvim", "b.ts"], "b.ts")

    expect(s.tabs).toHaveLength(3)
    const shellTab = s.tabs.find((tab) => tab.id === shellId)
    expect(shellTab).toMatchObject({ kind: "command" })
    expect(shellTab).not.toHaveProperty("purpose")
    expect(s.tabs.filter((tab) => tab.kind === "command" && tab.purpose === "editor")).toHaveLength(1)
  })

  it("openContentTab opens then reuses the single read-only preview slot", () => {
    let s = openContentTab(initialTabs(), "src/a.ts", "a.ts", "origin/main")
    const contentId = s.activeId
    expect(s.tabs).toHaveLength(2)
    expect(s.tabs[1]).toMatchObject({ kind: "content", id: contentId, relPath: "src/a.ts", base: "origin/main" })
    s = openContentTab(s, "src/b.ts", "b.ts")
    expect(s.tabs).toHaveLength(2)
    expect(s.activeId).toBe(contentId)
    expect(findContentTab(s)).toMatchObject({ relPath: "src/b.ts", base: undefined })
  })

  it("setTabSessionId records the pinned id on engine tabs and ignores command tabs", () => {
    let s = setTabSessionId(initialTabs(), "tab-1", "uuid-1")
    expect(s.tabs[0]).toMatchObject({ kind: "engine", sessionId: "uuid-1" })
    s = openEditorTab(s, ["sh", "-c", "nvim x"], "x")
    const after = setTabSessionId(s, "tab-2", "uuid-2")
    expect(after.tabs[1]).not.toHaveProperty("sessionId", "uuid-2")
  })

  it("setTabSplit persists a tab's split tree across rehydrate; null clears it", () => {
    const tree = splitActive(initialSplit(null), "row", ["/bin/zsh"])
    let s = setTabSessionId(initialTabs(), "tab-1", "uuid-1")
    s = setTabSplit(s, "tab-1", tree)
    expect(s.tabs[0].splitTree).toEqual(tree)
    const back = rehydrateTabs(JSON.parse(JSON.stringify(s)), ["/bin/zsh"])
    expect(back.tabs[0]).toMatchObject({ kind: "engine", sessionId: "uuid-1" })
    expect(back.tabs[0].splitTree).toEqual(tree)
    expect(setTabSplit(s, "tab-1", null).tabs[0].splitTree).toBeNull()
    expect(setTabSplit(s, "tab-99", null)).toBe(s)
  })

  it("markTabSpawned flips once on engine tabs and is identity-stable after", () => {
    const s = markTabSpawned(initialTabs(), "tab-1")
    expect(s.tabs[0]).toMatchObject({ kind: "engine", spawned: true })
    const again = markTabSpawned(s, "tab-1")
    expect(again.tabs[0]).toBe(s.tabs[0])
  })

  it("setTabSpawned corrects a stale spawned flag in both directions", () => {
    const up = setTabSpawned(initialTabs(), "tab-1", true)
    expect(up.tabs[0]).toMatchObject({ spawned: true })
    const down = setTabSpawned(up, "tab-1", false)
    expect(down.tabs[0]).toMatchObject({ spawned: false })
    expect(setTabSpawned(down, "tab-1", false).tabs[0]).toBe(down.tabs[0])
  })

  it("autoTitle fills the display gap under a manual title", () => {
    let s = setTabAutoTitle(initialTabs(), "tab-1", "fix the resize race")
    expect(s.tabs[0].autoTitle).toBe("fix the resize race")
    s = renameActiveTab(s, "my name")
    expect(s.tabs[0].title).toBe("my name")
    expect(s.tabs[0].autoTitle).toBe("fix the resize race")
  })

  it("junk first-prompt autoTitles ('1', 'ok', '?!') fall back to the vendor default", () => {
    const s = setTabAutoTitle(initialTabs(), "tab-1", "1")
    expect(tabTitle(s.tabs[0], "claude")).toBe("claude 1")
    expect(meaningfulAutoTitle("ok")).toBeNull()
    expect(meaningfulAutoTitle("?!")).toBeNull()
    expect(meaningfulAutoTitle("123")).toBeNull()
    expect(meaningfulAutoTitle(" fix the race ")).toBe("fix the race")
  })

  it("hasEngineLeaf tracks whether leaf-1 survives a split", () => {
    expect(hasEngineLeaf(null)).toBe(true)
    expect(hasEngineLeaf(undefined)).toBe(true)
    const split = splitActive(initialSplit(null), "row", ["/bin/zsh"])
    expect(hasEngineLeaf(split)).toBe(true)
    const engineClosed = removeLeaf(split, "leaf-1")
    expect(engineClosed).not.toBeNull()
    expect(hasEngineLeaf(engineClosed)).toBe(false)
  })

  it("engineTabArgv: pin fresh, resume dead spawned sessions, bare when unpinnable", () => {
    const tab = (over: Partial<EngineTab>): EngineTab => ({
      kind: "engine",
      id: "tab-1",
      title: null,
      ordinal: 1,
      ...over,
    })
    const base = ["claude"] as const
    expect(engineTabArgv(tab({ sessionId: null }), base, false)).toEqual(["claude"])
    expect(engineTabArgv(tab({ sessionId: "u1" }), base, false)).toEqual(["claude", "--session-id", "u1"])
    expect(engineTabArgv(tab({ sessionId: "u1", spawned: true }), base, true)).toEqual(["claude", "--session-id", "u1"])
    expect(engineTabArgv(tab({ sessionId: "u1", spawned: true }), base, false)).toEqual(["claude", "--resume", "u1"])
  })

  it("engineTabSpawnFor: the initial prompt rides only the first engine tab's first spawn", () => {
    const s = addTab(initialTabs())
    const first = s.tabs[0] as EngineTab
    const second = s.tabs[1] as EngineTab
    const base = ["claude"] as const
    const opts = {
      live: false,
      shell: "/bin/zsh",
      prompt: "fix the bug",
      task: { id: "task-1", kind: "task" as const, vendor: "claude" as const, repo: "/repo" },
      worktreePath: "/repo/.worktrees/task-1",
      protocolGates: { status: () => false, notes: () => false, dispatcher: () => false },
    }
    const firstSpawn = engineTabSpawnFor(s, first, base, opts)
    expect(firstSpawn.command.slice(0, 2)).toEqual(["/bin/zsh", "-ilc"])
    expect(firstSpawn.command[2]).toContain("claude 'fix the bug")
    expect(firstSpawn.command[2]).not.toContain("set-branch")
    expect(engineTabSpawnFor(s, second, base, opts).command[2]).not.toContain("fix the bug")
    const spawned = markTabSpawned(s, "tab-1")
    expect(engineTabSpawnFor(spawned, spawned.tabs[0] as EngineTab, base, opts).command[2]).not.toContain("fix the bug")
    expect(engineTabSpawnFor(s, first, base, { ...opts, live: true }).command[2]).not.toContain("fix the bug")
    expect(engineTabSpawnFor(s, first, base, { ...opts, prompt: undefined }).command[2]).not.toContain("fix the bug")
    const mixed: TabsState = {
      tabs: [
        { kind: "command", id: "tab-1", title: null, ordinal: 1, command: ["/bin/zsh"] },
        { kind: "engine", id: "tab-2", title: null, ordinal: 2 },
      ],
      activeId: "tab-2",
      nextOrdinal: 3,
    }
    expect(engineTabSpawnFor(mixed, mixed.tabs[1] as EngineTab, base, opts).command[2]).toContain("claude 'fix the bug")
    const pinned = setTabSessionId(s, "tab-1", "u1")
    expect(engineTabSpawnFor(pinned, pinned.tabs[0] as EngineTab, base, opts).command[2]).toContain(
      "claude --session-id u1 'fix the bug",
    )
  })

  it("tabExitAction: dead-on-attach resumes once; every other exit closes the tab", () => {
    const engine: EngineTab = { kind: "engine", id: "tab-1", title: null, ordinal: 1, sessionId: "u1", spawned: true }
    expect(
      tabExitAction({ kind: "command", id: "tab-2", title: null, ordinal: 2, command: ["zsh"] }, true, false),
    ).toBe("close")
    expect(tabExitAction(engine, true, false)).toBe("resume")
    expect(tabExitAction(engine, true, true)).toBe("close")
    expect(tabExitAction(engine, false, false)).toBe("close")
    expect(tabExitAction({ ...engine, sessionId: null }, true, false)).toBe("close")
    expect(tabExitAction({ ...engine, spawned: undefined }, true, false)).toBe("close")
  })

  it("shellSpawn wraps an engine argv in the user's shell with the line typed in", () => {
    expect(shellSpawn(["claude", "--session-id", "u1"], "/bin/zsh")).toEqual({
      command: ["/bin/zsh"],
      initialInput: "claude --session-id u1\r",
    })
    expect(shellCommandLine(["claude", "--append-system-prompt", "be terse"])).toBe(
      "claude --append-system-prompt 'be terse'",
    )
    expect(shellCommandLine(["echo", "it's", ""])).toBe("echo 'it'\\''s' ''")
  })

  it("shellSpawn env rides the typed line as an `env K=V` prefix", () => {
    expect(shellSpawn(["claude"], "/bin/zsh", { ROVE_TASK_ID: "t1", ROVE_TAB_ID: "tab-2" })).toEqual({
      command: ["/bin/zsh"],
      initialInput: "env ROVE_TASK_ID=t1 ROVE_TAB_ID=tab-2 claude\r",
    })
    expect(shellSpawn(["claude"], "/bin/zsh", {}).initialInput).toBe("claude\r")
  })

  it("shellIdentityInput builds the typed export line for bare shell tabs", () => {
    expect(shellIdentityInput("t1", "tab-4")).toBe(
      ' export ROVE_TASK_ID=t1 ROVE_TAB_ID=tab-4 CODEX_THREAD_ID= CLAUDECODE= PATH="$PATH:$HOME/.local/bin:$HOME/.kimi-code/bin" && clear\r',
    )
    expect(shellIdentityInput("t 1", "tab-4")).toBe(
      " export ROVE_TASK_ID='t 1' ROVE_TAB_ID=tab-4 CODEX_THREAD_ID= CLAUDECODE= PATH=\"$PATH:$HOME/.local/bin:$HOME/.kimi-code/bin\" && clear\r",
    )
  })

  it("engineTabSpawnFor exports the task+tab identity in the launch script", () => {
    const state = addTab(initialTabs())
    const tab = state.tabs[1] as EngineTab
    const spawn = engineTabSpawnFor(state, tab, ["claude"], {
      live: false,
      shell: "/bin/zsh",
      task: { id: "01TASK", kind: "task" },
      worktreePath: "/wt",
    })
    expect(spawn.command[2]).toContain("export ROVE_TASK_ID='01TASK' ROVE_TAB_ID='tab-2' CODEX_THREAD_ID= CLAUDECODE=")
  })

  it("collapseSplit folds only a sole-survivor leaf-1; isTabSplit gates the chord fall-through", () => {
    const unsplit = initialSplit<readonly string[] | null>(null)
    expect(collapseSplit(unsplit)).toBeNull()
    expect(isTabSplit(null)).toBe(false)
    expect(isTabSplit(unsplit)).toBe(false)
    const split = splitActive(unsplit, "row", ["/bin/zsh"])
    expect(collapseSplit(split)).toBe(split)
    expect(isTabSplit(split)).toBe(true)
    const shellClosed = removeLeaf(split, "leaf-2")
    expect(shellClosed).not.toBeNull()
    expect(collapseSplit(shellClosed!)).toBeNull()
    const engineClosed = removeLeaf(split, "leaf-1")
    expect(engineClosed).not.toBeNull()
    expect(collapseSplit(engineClosed!)).toBe(engineClosed)
    expect(isTabSplit(engineClosed!)).toBe(false)
  })
})
