import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { tabsSection } from "@sma1lboy/rove-api/cli/api/handlers/task/handlers-inspect.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

let home: string
const saved: Record<string, string | undefined> = {}
const ENV_KEYS = ["HOME", "ROVE_HOME_DIR", "ROVE_DAEMON_SOCKET_PATH", "ROVE_PTY_SOCKET_PATH"] as const

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-inspect-"))
  for (const key of ENV_KEYS) saved[key] = process.env[key]
  process.env.HOME = home
  process.env.ROVE_HOME_DIR = home
  process.env.ROVE_DAEMON_SOCKET_PATH = join(home, "no-daemon.sock")
  process.env.ROVE_PTY_SOCKET_PATH = join(home, "no-pty.sock")
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = saved[key]
  }
  rmSync(home, { recursive: true, force: true })
})

function seedHome(): void {
  mkdirSync(join(home, ".config", "rove"), { recursive: true })
  writeFileSync(
    join(home, ".config", "rove", "state.json"),
    JSON.stringify({
      "terminalTabs.t1": {
        tabs: [{ kind: "engine", id: "tab-1", title: null, ordinal: 1, lastTitle: "crashed run" }],
        activeId: "tab-1",
        nextOrdinal: 2,
      },
    }),
    "utf8",
  )
  mkdirSync(join(home, ".rove"), { recursive: true })
  writeFileSync(
    join(home, ".rove", "pty-exits.json"),
    JSON.stringify({
      "t1::tab-1": {
        key: "t1::tab-1",
        pid: 74965,
        code: 1,
        signal: null,
        at: "2026-08-11T00:00:00.000Z",
        tail: ["FATAL: missing config"],
      },
      "other::tab-1": {
        key: "other::tab-1",
        pid: 1,
        code: null,
        signal: "SIGKILL",
        at: "2026-08-11T01:00:00.000Z",
        tail: [],
      },
    }),
    "utf8",
  )
}

type InspectResult = {
  daemon: unknown
  sessions: unknown
  sessionExits: Array<{ key: string; code: number | null; tail: string[] }>
  tabs: Record<string, { tabs: Array<{ id: string; lastTitle: string | null }> }>
}

describe("rove api inspect (offline)", () => {
  it("degrades daemon/sessions to null and reads tabs + death records from disk", async () => {
    seedHome()
    const res = (await invokeVerb("inspect", [], { client: null })) as InspectResult
    expect(res.daemon).toBeNull()
    expect(res.sessions).toBeNull()
    expect(res.tabs.t1?.tabs[0]).toMatchObject({ id: "tab-1", lastTitle: "crashed run" })
    expect(res.sessionExits).toHaveLength(2)
    expect(res.sessionExits.find((r) => r.key === "t1::tab-1")).toMatchObject({
      code: 1,
      tail: ["FATAL: missing config"],
    })
  })

  it("narrows every section to --task-id, including the death records", async () => {
    seedHome()
    const res = (await invokeVerb("inspect", ["--task-id", "t1"], { client: null })) as InspectResult
    expect(res.sessionExits).toHaveLength(1)
    expect(res.sessionExits[0]?.key).toBe("t1::tab-1")
    expect(Object.keys(res.tabs)).toEqual(["t1"])
  })
})

describe("inspect tabs section reconciliation", () => {
  type TabsOut = Record<string, { activeId: string | null; tabs: { id: string }[]; unregistered?: string[] }>

  it("flags an alive session missing from the task's snapshot", () => {
    seedHome()
    const out = tabsSection("t1", [
      { key: "t1::tab-1", alive: true },
      { key: "t1::tab-9", alive: true },
    ]) as TabsOut
    expect(out.t1?.tabs.map((t) => t.id)).toEqual(["tab-1"])
    expect(out.t1?.unregistered).toEqual(["tab-9"])
  })

  it("reports a task with live sessions but no snapshot at all", () => {
    seedHome()
    const out = tabsSection(undefined, [{ key: "ghost::tab-1", alive: true }]) as TabsOut
    expect(out.ghost).toEqual({ activeId: null, tabs: [], unregistered: ["tab-1"] })
  })

  it("stays quiet when snapshot and sessions agree (and when sessions are unknowable)", () => {
    seedHome()
    const agreed = tabsSection("t1", [{ key: "t1::tab-1", alive: true }]) as TabsOut
    expect(agreed.t1?.unregistered).toBeUndefined()
    const offline = tabsSection("t1", null) as TabsOut
    expect(offline.t1?.unregistered).toBeUndefined()
  })
})
