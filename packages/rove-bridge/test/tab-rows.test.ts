import { expect, test } from "bun:test"
import { tabRows } from "../src/rove-ops.ts"

const row = (extra: Record<string, unknown>) =>
  ({
    id: "tab-1",
    kind: "engine",
    title: null,
    vendor: "claude",
    liveVendor: null,
    lastTitle: null,
    liveTitle: null,
    autoTitle: null,
    alive: true,
    engineAlive: true,
    exit: null,
    ...extra,
  }) as never

test("an engine tab's conversation is the name the engine gave the session, never its bare product name", () => {
  const [named] = tabRows([row({ lastTitle: "Fix the login redirect" })])
  const [bare] = tabRows([row({ lastTitle: "Claude Code" })])
  const [renamed] = tabRows([row({ title: "My name", lastTitle: "Fix the login redirect" })])
  expect(named?.conversation).toBe("Fix the login redirect")
  expect(bare?.conversation).toBeNull()
  expect(renamed?.conversation).toBe("My name")
})

test("with no TUI open to record lastTitle, the live session title names the conversation, status prefix stripped", () => {
  const [live] = tabRows([row({ vendor: "omp", liveTitle: "π > 查询LayerFS作为Tasks后端进展" })])
  const [stale] = tabRows([row({ lastTitle: "old name", liveTitle: "Ungrouped 标题刷新问题" })])
  expect(live?.conversation).toBe("查询LayerFS作为Tasks后端进展")
  expect(stale?.conversation).toBe("Ungrouped 标题刷新问题")
})

test("a shell tab has no conversation", () => {
  const [shell] = tabRows([row({ kind: "command", lastTitle: "vim" })])
  expect(shell?.conversation).toBeNull()
})

test("an engine tab carries the protocol of the engine its process runs, not only the one it was started with, and none when neither is known", () => {
  const [started] = tabRows([row({})])
  const [switched] = tabRows([row({ liveVendor: "codex" })])
  const [shell] = tabRows([row({ kind: "shell", vendor: null })])
  const [unknown] = tabRows([row({ vendor: null })])
  expect(started?.engineProtocol).toBe("claude")
  expect(switched?.engineProtocol).toBe("codex")
  expect(shell?.engineProtocol).toBeNull()
  expect(unknown?.engineProtocol).toBeNull()
})

test("a tab that names no engine is judged as its task's engine, and the exit record's own engine wins", () => {
  const exit = { code: 127, signal: null, at: "", tail: ["zsh:1: command not found: codex"] }
  const dead = { vendor: null, engineAlive: false, exit }
  const [ofTask] = tabRows([row(dead)], undefined, "codex")
  expect(ofTask?.exit?.failure).toMatchObject({ cause: "notInstalled", engine: "Codex" })
  const [ofRecord] = tabRows([row({ ...dead, exit: { ...exit, vendor: "codex" } })], undefined, "claude")
  expect(ofRecord?.exit?.failure).toMatchObject({ cause: "notInstalled", engine: "Codex" })
})
