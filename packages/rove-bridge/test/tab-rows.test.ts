import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { joinTaskTabs } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import { readPtyExitRecords, recordEngineExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-exit-store.ts"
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

test("a tab that names no engine yet is called by its task's engine, and the engine its process runs wins", () => {
  const waiting = { vendor: null, engineAlive: false }
  const [ofTask] = tabRows([row({ ...waiting, lastTitle: "Codex" })], undefined, "codex")
  const [running] = tabRows([row({ vendor: null, liveVendor: "claude" })], undefined, "codex")
  const [unknown] = tabRows([row(waiting)])
  const [shell] = tabRows([row({ kind: "shell", vendor: null })], undefined, "codex")
  expect(ofTask).toMatchObject({ engineName: "Codex", conversation: null })
  expect(running?.engineName).toBe("Claude")
  expect(unknown?.engineName).toBeNull()
  expect(shell?.engineName).toBeNull()
})

test("a tab that names no engine is judged as its task's engine, and the exit record's own engine wins", () => {
  const exit = { code: 127, signal: null, at: "", tail: ["zsh:1: command not found: codex"] }
  const dead = { vendor: null, engineAlive: false, exit }
  const [ofTask] = tabRows([row(dead)], undefined, "codex")
  expect(ofTask?.exit?.failure).toMatchObject({ cause: "notInstalled", engine: "Codex" })
  const [ofRecord] = tabRows([row({ ...dead, exit: { ...exit, vendor: "codex" } })], undefined, "claude")
  expect(ofRecord?.exit?.failure).toMatchObject({ cause: "notInstalled", engine: "Codex" })
})

const GOODBYE = "\x1b[>4m\x1b[<u\x1b[>4m\r\nResume this session with:\r\nclaude --resume 3f0c2d1e-5a64\r\n"
const banner = (code: number) =>
  `\r\n  ⚠ Engine exited (code ${code}). Check Settings → Engines and fix the launch command.\r\n`

function failureAfter(tail: string, extra: { atStart?: true } = {}) {
  const path = join(mkdtempSync(join(tmpdir(), "tab-exit-")), "pty-exits.json")
  recordEngineExit({ key: "t1::tab-1", vendor: "claude", pid: 7, at: "2026-12-21T20:24:00.000Z", tail, ...extra }, path)
  const sessions = [{ key: "t1::tab-1", alive: true }]
  const tabs = { tabs: [{ id: "tab-1", kind: "engine", vendor: "claude" }], activeId: "tab-1" }
  const [tab] = tabRows(
    joinTaskTabs(tabs as never, "t1", sessions, readPtyExitRecords(path), undefined, new Map([["t1::tab-1", false]])),
  )
  return tab?.exit?.failure
}

test("an engine stopped by a signal once it was running is called stopped, without the lines it said goodbye with", () => {
  for (const code of [129, 130, 137, 143])
    expect(failureAfter(`You've hit your usage limit\r\n${GOODBYE}${banner(code)}`)).toEqual({
      cause: "stopped",
      engine: "Claude",
    })
})

test("an engine that ended by itself, or was stopped as it started, still shows what it printed, free of terminal codes", () => {
  const output = "Resume this session with:\nclaude --resume 3f0c2d1e-5a64"
  expect(failureAfter(`${GOODBYE}${banner(3)}`)).toEqual({ cause: "unknown", engine: "Claude", output })
  expect(failureAfter(`${GOODBYE}${banner(143)}`, { atStart: true })).toEqual({
    cause: "stopped",
    engine: "Claude",
    output,
  })
})

test("a terminal the system killed by signal, with no exit code, is called stopped too", () => {
  const exit = { code: null, signal: "SIGKILL", at: "", layer: "pty" }
  const [tab] = tabRows([row({ alive: false, engineAlive: false, exit })])
  expect(tab?.exit?.failure).toEqual({ cause: "stopped", engine: "Claude" })
})

test("leaving the shell an engine left behind does not change why the engine ended", () => {
  const exit = (tail: string[], code: number | null, signal: string | null = null) => {
    const [tab] = tabRows([
      row({ alive: false, engineAlive: false, exit: { code, signal, at: "", layer: "pty", tail } }),
    ])
    return tab?.exit?.failure?.cause
  }
  const missing = ["zsh:1: command not found: claude", banner(127)]
  expect(exit(missing, 130)).toBe("notInstalled")
  expect(exit(missing, null, "SIGHUP")).toBe("notInstalled")
  expect(exit([banner(143)], 1)).toBe("stopped")
  expect(exit(["$ "], 130)).toBe("unknown")
})
