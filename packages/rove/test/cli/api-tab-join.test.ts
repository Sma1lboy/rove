import { hasLiveEngineTab } from "@sma1lboy/rove-api/cli/api/tabs/task-running.ts"
import { findHostedEngineKey } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { joinTaskTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TabsState } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { describe, expect, it } from "vitest"

describe("hasLiveEngineTab (the get-task/collect .running rule)", () => {
  const snapshot = (tabs: unknown[]): TabsState =>
    ({ tabs, activeId: "tab-1", nextOrdinal: tabs.length + 1 }) as unknown as TabsState

  it("counts a live LATER engine tab when tab-1 is dead — the issue-#5 bug", () => {
    const snap = snapshot([
      { kind: "engine", id: "tab-1", title: null, ordinal: 1 },
      { kind: "engine", id: "tab-2", title: null, ordinal: 2 },
    ])
    const sessions = [
      { key: "t1::tab-1", alive: false },
      { key: "t1::tab-2", alive: true },
    ]
    expect(hasLiveEngineTab(snap, "t1", sessions)).toBe(true)
  })

  it("non-engine tabs and other tasks' sessions never count", () => {
    const snap = snapshot([
      { kind: "engine", id: "tab-1", title: null, ordinal: 1 },
      { kind: "command", id: "tab-2", title: "editor", ordinal: 2, command: ["nvim"] },
    ])
    const sessions = [
      { key: "t1::tab-1", alive: false },
      { key: "t1::tab-2", alive: true },
      { key: "t2::tab-1", alive: true },
    ]
    expect(hasLiveEngineTab(snap, "t1", sessions)).toBe(false)
  })

  it("a live PTY whose ENGINE is gone does not count as running", () => {
    const snap = snapshot([{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }])
    const sessions = [{ key: "t1::tab-1", alive: true }]
    expect(hasLiveEngineTab(snap, "t1", sessions, new Map([["t1::tab-1", false]]))).toBe(false)
    expect(hasLiveEngineTab(snap, "t1", sessions, new Map([["t1::tab-1", true]]))).toBe(true)
  })

  it("a tab nothing walked still counts — 'couldn't look' is not 'stopped'", () => {
    const snap = snapshot([{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }])
    expect(hasLiveEngineTab(snap, "t1", [{ key: "t1::tab-1", alive: true }], new Map())).toBe(true)
  })
})

describe("joinTaskTabs", () => {
  it("maps snapshot fields and joins per-tab liveness on the tab's own key", () => {
    const snap = {
      tabs: [
        {
          kind: "engine",
          id: "tab-1",
          title: "renamed",
          ordinal: 1,
          lastTitle: "building",
          autoTitle: "first prompt",
          sessionId: "s1",
        },
        { kind: "engine", id: "tab-2", title: null, ordinal: 2, vendor: "codex", liveVendor: "codex" },
      ],
      activeId: "tab-2",
      nextOrdinal: 3,
    } as unknown as TabsState
    const rows = joinTaskTabs(snap, "t1", [
      { key: "t1::tab-2", alive: true, title: "Fix the login redirect" },
      { key: "t1::tab-1::leaf-2", alive: true },
    ])
    expect(rows).toEqual([
      {
        id: "tab-1",
        kind: "engine",
        title: "renamed",
        vendor: null,
        liveVendor: null,
        lastTitle: "building",
        liveTitle: null,
        autoTitle: "first prompt",
        alive: false,
        engineAlive: false,
        exit: null,
        sessionId: "s1",
      },
      {
        id: "tab-2",
        kind: "engine",
        title: null,
        vendor: "codex",
        liveVendor: "codex",
        lastTitle: null,
        liveTitle: "Fix the login redirect",
        autoTitle: null,
        alive: true,
        engineAlive: null,
        exit: null,
      },
    ])
  })

  const vendorSnap = (tabs: unknown[]): TabsState =>
    ({ tabs, activeId: "tab-1", nextOrdinal: tabs.length + 1 }) as unknown as TabsState

  it("a live foreground-walk verdict overrides the recorded liveVendor", () => {
    const snap = vendorSnap([
      { kind: "command", id: "tab-1", title: null, ordinal: 1 },
      { kind: "engine", id: "tab-2", title: null, ordinal: 2, liveVendor: "codex" },
      { kind: "engine", id: "tab-3", title: null, ordinal: 3, liveVendor: "codex" },
    ])
    const rows = joinTaskTabs(
      snap,
      "t1",
      [
        { key: "t1::tab-1", alive: true },
        { key: "t1::tab-2", alive: true },
        { key: "t1::tab-3", alive: true },
      ],
      {},
      new Map([
        ["t1::tab-1", "claude"],
        ["t1::tab-2", null],
      ]),
    )
    expect(rows.map((r) => r.liveVendor)).toEqual(["claude", null, "codex"])
  })

  it("a split shell pane carries its own walk verdict, so an engine typed into it is named", () => {
    const splitTree = {
      root: {
        kind: "group",
        orientation: "row",
        children: [
          { kind: "leaf", id: "leaf-1", content: null },
          { kind: "leaf", id: "leaf-2", content: ["/bin/zsh", "-l"] },
          { kind: "leaf", id: "leaf-3", content: ["/bin/zsh", "-l"] },
        ],
      },
      activeLeafId: "leaf-2",
      nextOrdinal: 4,
    }
    const [row] = joinTaskTabs(
      vendorSnap([{ kind: "engine", id: "tab-1", title: null, ordinal: 1, vendor: "claude", splitTree }]),
      "t1",
      [
        { key: "t1::tab-1", alive: true },
        { key: "t1::tab-1::leaf-2", alive: true },
        { key: "t1::tab-1::leaf-3", alive: true },
      ],
      {},
      new Map([
        ["t1::tab-1", "claude"],
        ["t1::tab-1::leaf-2", "codex"],
        ["t1::tab-1::leaf-3", null],
      ]),
    )
    const root = row?.split?.root
    const leaves = root?.kind === "group" ? root.children : []
    expect(leaves.map((l) => (l.kind === "leaf" ? [l.id, l.liveVendor] : null))).toEqual([
      ["leaf-1", undefined],
      ["leaf-2", "codex"],
      ["leaf-3", null],
    ])
  })

  it("an unasked pty host leaves every liveness field null, not false", () => {
    const snap = { tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1 }] } as unknown as TabsState
    const rows = joinTaskTabs(snap, "t1", null)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.alive).toBeNull()
    expect(rows[0]?.engineAlive).toBeNull()
    expect(rows[0]?.exit).toBeNull()
  })

  it("a task with no snapshot still lists its live sessions as unregistered rows", () => {
    expect(joinTaskTabs(undefined, "t1", [{ key: "t1::tab-1", alive: true }])).toEqual([
      {
        id: "tab-1",
        kind: "engine",
        title: null,
        vendor: null,
        liveVendor: null,
        lastTitle: null,
        liveTitle: null,
        autoTitle: null,
        alive: true,
        engineAlive: null,
        exit: null,
        unregistered: true,
      },
    ])
  })

  it("surfaces an alive session the snapshot does not list — the invisible engine", () => {
    const snap = {
      tabs: [{ kind: "engine", id: "tab-2", title: null, ordinal: 2 }],
      activeId: "tab-2",
      nextOrdinal: 3,
    } as unknown as TabsState
    const rows = joinTaskTabs(snap, "t1", [
      { key: "t1::tab-1", alive: true },
      { key: "t1::tab-2", alive: true },
    ])
    expect(rows.map((r) => ({ id: r.id, alive: r.alive, unregistered: r.unregistered ?? false }))).toEqual([
      { id: "tab-2", alive: true, unregistered: false },
      { id: "tab-1", alive: true, unregistered: true },
    ])
  })

  it("dead sessions and split leaves never mint unregistered rows", () => {
    const snap = {
      tabs: [{ kind: "engine", id: "tab-2", title: null, ordinal: 2 }],
      activeId: "tab-2",
      nextOrdinal: 3,
    } as unknown as TabsState
    const rows = joinTaskTabs(snap, "t1", [
      { key: "t1::tab-1", alive: false },
      { key: "t1::tab-2::leaf-1", alive: true },
      { key: "t1::tab-2", alive: true },
    ])
    expect(rows.map((r) => r.id)).toEqual(["tab-2"])
  })

  const oneTabSnap = (id: string): TabsState =>
    ({ tabs: [{ kind: "engine", id, title: null, ordinal: 1 }], activeId: id, nextOrdinal: 2 }) as TabsState

  it("shows an update through a gap between engines and stops hiding exits when the marker expires", () => {
    const visible = (reopening: number, updating: boolean) => {
      const before = oneTabSnap("tab-1")
      const tabs = before.tabs.map((tab) => ({ ...tab, reopening, updating }))
      const exit = { code: 1, signal: null, at: "2026-12-26T00:00:00Z" }
      return joinTaskTabs({ ...before, tabs }, "t1", [], { "t1::tab-1": exit })[0]
    }
    const active = visible(Date.now() - 40_000, true)
    expect(active).toMatchObject({ engineAlive: null, exit: null })
    expect(active?.updating?.remainingMs).toBeGreaterThan(0)
    expect(active?.updating?.remainingMs).toBeLessThanOrEqual(20_000)
    expect(visible(Date.now(), false)?.updating).toBeUndefined()
    expect(visible(1, true)?.updating).toBeUndefined()
    expect(visible(1, true)?.exit?.code).toBe(1)
  })

  it("takes the durable record's banner code when the live host's exit has none", () => {
    const at = "2026-08-11T00:00:00.000Z"
    const rows = joinTaskTabs(
      oneTabSnap("tab-1"),
      "t1",
      [{ key: "t1::tab-1", alive: false, exit: { code: null, signal: "SIGKILL", at } }],
      {
        "t1::tab-1": { code: 143, signal: null, at, layer: "pty", tail: ["Engine exited (code 143)."] },
      },
    )
    expect(rows[0]?.exit).toMatchObject({ code: 143, signal: "SIGKILL", layer: "pty" })
  })

  it("a restored session whose own exit is null does not inherit an older death record", () => {
    const stale = { code: null, signal: "SIGKILL", at: "2026-11-26T12:46:52.251Z", tail: ["old"] }
    const rows = joinTaskTabs(oneTabSnap("tab-1"), "t1", [{ key: "t1::tab-1", alive: false, exit: null }], {
      "t1::tab-1": stale,
    })
    expect(rows[0]?.exit).toBeNull()
  })

  it("keeps clean exits quiet: code 0 reports exit null — the no-noise rule", () => {
    const exit = { code: 0, signal: null, at: "2026-08-11T00:00:00.000Z" }
    const rows = joinTaskTabs(oneTabSnap("tab-1"), "t1", [{ key: "t1::tab-1", alive: false, exit }])
    expect(rows[0]?.exit).toBeNull()
  })

  it("a dead tab carries the durable record's output tail, so the cause is readable", () => {
    const record = {
      code: 1,
      signal: null,
      at: "2026-08-11T00:00:00.000Z",
      tail: ["Error: ENOSPC: no space left on device", "  at write (node:fs)"],
    }
    const rows = joinTaskTabs(oneTabSnap("tab-1"), "t1", [], { "t1::tab-1": record })
    expect(rows[0]?.exit).toEqual({ ...record, layer: "pty" })
  })

  it("a stale record never captions a NEWER death — different `at`, no tail borrowed", () => {
    const fresh = { code: 137, signal: "SIGKILL", at: "2026-08-12T00:00:00.000Z" }
    const older = { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z", tail: ["from the PREVIOUS incarnation"] }
    const rows = joinTaskTabs(oneTabSnap("tab-1"), "t1", [{ key: "t1::tab-1", alive: false, exit: fresh }], {
      "t1::tab-1": older,
    })
    expect(rows[0]?.exit).toEqual({ ...fresh, layer: "pty" })
    expect(rows[0]?.exit).not.toHaveProperty("tail")
  })

  it("a snapshot claiming a live engine loses to the pty truth: dead reads dead, with its cause", () => {
    const snap = {
      tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, liveVendor: "claude" }],
      activeId: "tab-1",
      nextOrdinal: 2,
    } as unknown as TabsState
    const record = { code: 1, signal: null, at: "2026-08-11T00:00:00.000Z", tail: ["Fatal: engine exited"] }
    const sessions = [{ key: "t1::tab-1", alive: false }]

    const rows = joinTaskTabs(snap, "t1", sessions, { "t1::tab-1": record })
    expect(rows[0]).toMatchObject({ id: "tab-1", alive: false, exit: record })
    expect(hasLiveEngineTab(snap, "t1", sessions)).toBe(false)
  })

  describe("engine-layer exit on a tab whose session outlived its engine", () => {
    const engineRecord = {
      code: 143,
      signal: null,
      at: "2026-08-11T00:00:00.000Z",
      layer: "engine" as const,
      tail: ["  ⚠ Engine exited (code 143). Check Settings → Engines and fix the launch command."],
    }
    const alive = [{ key: "t1::tab-1", alive: true }]

    it("reports the death the store already holds", () => {
      const rows = joinTaskTabs(
        oneTabSnap("tab-1"),
        "t1",
        alive,
        { "t1::tab-1#engine": engineRecord },
        undefined,
        new Map([["t1::tab-1", false]]),
      )
      expect(rows[0]).toMatchObject({ alive: true, engineAlive: false, exit: engineRecord })
    })

    it("says nothing while an engine is running — a stale record must not caption a live one", () => {
      const rows = joinTaskTabs(
        oneTabSnap("tab-1"),
        "t1",
        alive,
        { "t1::tab-1#engine": engineRecord },
        undefined,
        new Map([["t1::tab-1", true]]),
      )
      expect(rows[0]).toMatchObject({ engineAlive: true, exit: null })
    })

    it("a pty-layer death of the session itself wins — the later, larger event", () => {
      const ptyRecord = { code: 1, signal: null, at: "2026-08-12T00:00:00.000Z" }
      const rows = joinTaskTabs(oneTabSnap("tab-1"), "t1", [{ key: "t1::tab-1", alive: false }], {
        "t1::tab-1": ptyRecord,
        "t1::tab-1#engine": engineRecord,
      })
      expect(rows[0]?.exit).toEqual({ ...ptyRecord, layer: "pty" })
    })

    it("a live session the snapshot never recorded carries the same engine death", () => {
      const rows = joinTaskTabs(
        undefined,
        "t1",
        alive,
        { "t1::tab-1#engine": engineRecord },
        undefined,
        new Map([["t1::tab-1", false]]),
      )
      expect(rows[0]).toMatchObject({ id: "tab-1", unregistered: true, engineAlive: false, exit: engineRecord })
    })
  })
})

describe("the engine-tab judgement is shared with delivery", () => {
  const shellLaunch = (inner: string): readonly string[] => ["/bin/zsh", "-ilc", inner]

  const cases: ReadonlyArray<{ name: string; sessions: PtySessionInfo[]; snapshot?: TabsState }> = [
    {
      name: "an engine tab the snapshot never recorded",
      sessions: [{ key: "t1::tab-4", alive: true, command: shellLaunch("exec claude --resume") }],
      snapshot: undefined,
    },
    {
      name: "a later engine tab, snapshot present but stale",
      sessions: [
        { key: "t1::tab-1", alive: false, command: shellLaunch("exec claude") },
        { key: "t1::tab-7", alive: true, command: shellLaunch("exec codex") },
      ],
      snapshot: { tabs: [{ kind: "engine", id: "tab-1" }], activeId: "tab-1", nextOrdinal: 2 } as unknown as TabsState,
    },
  ] as unknown as ReadonlyArray<{ name: string; sessions: PtySessionInfo[]; snapshot?: TabsState }>

  it.each(cases)("agrees on $name", ({ sessions, snapshot }) => {
    expect(findHostedEngineKey(sessions, "t1")).not.toBeNull()
    expect(hasLiveEngineTab(snapshot, "t1", sessions)).toBe(true)
  })

  it("still refuses a bare shell tab that neither half calls an engine", () => {
    const sessions = [{ key: "t1::tab-3", alive: true, command: ["/bin/zsh", "-il"] }] as unknown as PtySessionInfo[]
    expect(findHostedEngineKey(sessions, "t1")).toBeNull()
    expect(hasLiveEngineTab(undefined, "t1", sessions)).toBe(false)
  })

  it("recognises a CUSTOM engine by the task's own launch binary", () => {
    const sessions = [
      { key: "t1::tab-2", alive: true, command: shellLaunch("exec /opt/my-wrapper.sh") },
    ] as unknown as PtySessionInfo[]
    expect(hasLiveEngineTab(undefined, "t1", sessions)).toBe(false)
    expect(hasLiveEngineTab(undefined, "t1", sessions, undefined, "my-wrapper.sh")).toBe(true)
    expect(findHostedEngineKey(sessions, "t1", "my-wrapper.sh")).toBe("t1::tab-2")
  })
})
