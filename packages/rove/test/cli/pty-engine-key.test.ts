import { findEngineKey, isTaskKey, taskKeys } from "@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts"
import { hostedKeyFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { describe, expect, it } from "vitest"

function session(key: string, command: string[], alive = true): PtySessionInfo {
  return { key, alive, pid: alive ? 123 : null, command, title: "" }
}

describe("findEngineKey", () => {
  it("② with tab-1 engine + tab-2 shell, picks tab-1 (never the shell)", () => {
    const sessions = [session("t1::tab-1", ["claude"]), session("t1::tab-2", ["/bin/zsh"])]
    expect(findEngineKey(sessions, "t1", "claude")).toBe("t1::tab-1")
  })

  it("③ no engine tab → null (caller must NOT double-open)", () => {
    const sessions = [session("t1::tab-2", ["/bin/zsh"])]
    expect(findEngineKey(sessions, "t1", "claude")).toBeNull()
  })

  it("resolves a SHELL-WRAPPED engine tab when tab-1 is absent", () => {
    const sessions = [
      session("t1::tab-1", ["/bin/zsh", "-ilc", "export ROVE_TASK_ID='t1'\nclaude 'hi'"], false),
      session("t1::tab-2", ["/bin/zsh", "-ilc", "export ROVE_TASK_ID='t1' ROVE_TAB_ID='tab-2'\nclaude '--resume' 'x'"]),
    ]
    expect(findEngineKey(sessions, "t1", "claude")).toBe("t1::tab-2")
  })

  it("skips a DEAD tab-1 (an exited engine cannot receive a prompt)", () => {
    const sessions = [session("t1::tab-1", ["claude"], false)]
    expect(findEngineKey(sessions, "t1", "claude")).toBeNull()
  })

  it("without engineBin, still resolves tab-1 (liveness/teardown path)", () => {
    const sessions = [session("t1::tab-1", ["claude"])]
    expect(findEngineKey(sessions, "t1")).toBe("t1::tab-1")
  })

  it("resolves a live engine tab whose binary is NOT the task's vendor", () => {
    const sessions = [
      session("t1::tab-22", ["/bin/zsh", "-ilc", "export ROVE_TAB_ID='tab-22'\nclaude --session-id bf09"]),
    ]
    expect(findEngineKey(sessions, "t1", "claudecpa")).toBe("t1::tab-22")
  })

  it("prefers the task's OWN vendor tab over another engine's tab", () => {
    const sessions = [
      session("t1::tab-3", ["/bin/zsh", "-ilc", "codex"]),
      session("t1::tab-9", ["/bin/zsh", "-ilc", "claude"]),
    ]
    expect(findEngineKey(sessions, "t1", "claude")).toBe("t1::tab-9")
  })

  it("picks the LOWEST-numbered engine tab so a bare send is deterministic", () => {
    const sessions = [
      session("t1::tab-28", ["/bin/zsh", "-ilc", "claude"]),
      session("t1::tab-22", ["/bin/zsh", "-ilc", "claude"]),
    ]
    expect(findEngineKey(sessions, "t1", "claudecpa")).toBe("t1::tab-22")
  })

  it("a live SHELL-only tab is still not an engine (no cross-vendor false positive)", () => {
    const sessions = [session("t1::tab-4", ["/bin/zsh", "-il"])]
    expect(findEngineKey(sessions, "t1", "claudecpa")).toBeNull()
  })
})

describe("findEngineKey with a migrated child's alias", () => {
  const alias = { taskId: "p", tabId: "tab-3" }
  const parentScope = { claimed: ["p::tab-3"] }
  const childScope = { alias, claimed: ["p::tab-3"] }

  it("never hands a parent the PTY a child's conversation lives in", () => {
    const sessions = [session("p::tab-3", ["claude"])]
    expect(findEngineKey(sessions, "p", "claude")).toBe("p::tab-3")
    expect(findEngineKey(sessions, "p", "claude", parentScope)).toBeNull()
  })

  it("still finds the parent's own tabs beside the child's", () => {
    const sessions = [session("p::tab-3", ["claude"]), session("p::tab-5", ["claude"])]
    expect(findEngineKey(sessions, "p", "claude", parentScope)).toBe("p::tab-5")
  })

  it("resolves the child to the PTY its alias names", () => {
    const sessions = [session("p::tab-1", ["claude"]), session("p::tab-3", ["claude"])]
    expect(findEngineKey(sessions, "kid", "claude", childScope)).toBe("p::tab-3")
  })

  it("falls back to the child's own tabs once the aliased PTY is dead", () => {
    const sessions = [session("p::tab-3", ["claude"], false), session("kid::tab-1", ["claude"])]
    expect(findEngineKey(sessions, "kid", "claude", childScope)).toBe("kid::tab-1")
  })
})

describe("hostedKeyFor", () => {
  const alias = { taskId: "p", tabId: "tab-3" }

  it("names the parent-keyed PTY for the child's aliased tab and the child's own key for any other", () => {
    const scope = { alias, claimed: ["p::tab-3"] }
    expect(hostedKeyFor("kid", "tab-3", scope)).toBe("p::tab-3")
    expect(hostedKeyFor("kid", "tab-7", scope)).toBe("kid::tab-7")
  })

  it("refuses a parent's tab that a child's alias claims", () => {
    const scope = { claimed: ["p::tab-3"] }
    expect(hostedKeyFor("p", "tab-3", scope)).toBeNull()
    expect(hostedKeyFor("p", "tab-1", scope)).toBe("p::tab-1")
  })
})

describe("isTaskKey / taskKeys", () => {
  it("matches the segment before the first ::", () => {
    expect(isTaskKey("t1::tab-1", "t1")).toBe(true)
    expect(isTaskKey("t1", "t1")).toBe(true)
    expect(isTaskKey("t10::tab-1", "t1")).toBe(false)
  })

  it("taskKeys returns every key for the task (alive or not — teardown)", () => {
    const sessions = [
      session("t1::tab-1", ["claude"]),
      session("t1::tab-2", ["/bin/zsh"], false),
      session("t2::tab-1", ["claude"]),
    ]
    expect(taskKeys(sessions, "t1")).toEqual(["t1::tab-1", "t1::tab-2"])
  })
})
