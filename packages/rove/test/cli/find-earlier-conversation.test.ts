import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { encodeCwd } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/history.ts"
import type { SearchResult } from "@sma1lboy/rove-core/engine/history/session-search.ts"
import { kvStatePath } from "@sma1lboy/rove-core/env.ts"
import { terminalTabsKey } from "@sma1lboy/rove-core/state/tabs-persistence.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "./api-handler-fixtures.ts"

let home = ""
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "rove-earlier-")))
  vi.stubEnv("HOME", home)
  vi.stubEnv("ROVE_HOME_DIR", home)
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(home, ".claude"))
})
afterEach(() => vi.unstubAllEnvs())

let clock = Date.parse("2026-12-01T00:00:00Z")

function talk(cwd: string, sessionId: string, ...lines: string[]) {
  mkdirSync(cwd, { recursive: true })
  const file = join(home, ".claude", "projects", encodeCwd(cwd), `${sessionId}.jsonl`)
  mkdirSync(dirname(file), { recursive: true })
  const rows = lines.map((content, i) => {
    clock += 60_000
    return {
      type: "user",
      uuid: `${sessionId}-${i}`,
      sessionId,
      timestamp: new Date(clock).toISOString(),
      message: { role: "user", content },
    }
  })
  writeFileSync(file, `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`)
}

function openTab(taskId: string, sessionId: string) {
  const file = kvStatePath()
  mkdirSync(dirname(file), { recursive: true })
  const tab = { id: "tab-1", kind: "engine", vendor: "claude", sessionId, title: null, ordinal: 1 }
  writeFileSync(file, JSON.stringify({ [terminalTabsKey(taskId)]: { tabs: [tab], activeId: "tab-1", nextOrdinal: 2 } }))
}

function rove(tasks: ReturnType<typeof taskFixture>[], turns: Record<string, string>[] = []) {
  const client = new FakeClient({
    "task.list": () => ({ tasks }),
    "task.get": (payload) => ({ task: tasks.find((row) => row.id === (payload as { taskId: string }).taskId) }),
    "agentTurn.list": () => ({ turns }),
  })
  return (verb: string, ...argv: string[]) => invokeVerb(verb, argv, { client, runtime: stubRuntime() })
}

const own = (id: string) =>
  taskFixture({ id, title: id, vendor: "claude", kind: "worktree", worktreePath: join(home, id) } as never)

it("finds what was said before /clear and in a closed tab, and opens exactly that conversation", async () => {
  talk(join(home, "a"), "cleared", "the ledger export broke", "retry it")
  talk(join(home, "a"), "closed-tab", "ledger totals look wrong")
  talk(join(home, "a"), "current", "new topic", "ledger again")
  openTab("a", "current")
  const run = rove([own("a")], [{ taskId: "a", tabId: "tab-3", vendor: "claude", sessionId: "closed-tab" }])

  const { matches } = (await run("search", "--query", "ledger")) as SearchResult
  expect(new Map(matches.map((hit) => [hit.snippet, hit.sessionId]))).toEqual(
    new Map([
      ["ledger again", undefined],
      ["ledger totals look wrong", "closed-tab"],
      ["the ledger export broke", "cleared"],
    ]),
  )

  const read = (await run("read-output", "--task-id", "a", "--session", "cleared")) as {
    source: string
    history: { sessionId: string; messages: { blocks: { text: string }[] }[] }
  }
  expect(read.source).toBe("history")
  expect(read.history.sessionId).toBe("cleared")
  expect(read.history.messages.map((m) => m.blocks[0]?.text)).toEqual(["the ledger export broke", "retry it"])
})

it("gives a conversation to a task in a shared folder only when that task ran it", async () => {
  const shared = join(home, "shared")
  talk(shared, "by-b", "tune the ledger")
  talk(shared, "by-hand", "my own ledger notes")
  const tasks = ["b", "c"].map((id) => ({ ...own(id), worktreePath: shared }))
  const run = rove(tasks, [{ taskId: "b", vendor: "claude", sessionId: "by-b" }])

  const { matches } = (await run("search", "--query", "ledger")) as SearchResult
  expect(matches.map((hit) => [hit.taskId, hit.sessionId])).toEqual([["b", "by-b"]])
  await expect(run("read-output", "--task-id", "c", "--session", "by-b")).rejects.toMatchObject({
    code: "HISTORY_REQUIRED",
  })
  await expect(run("read-output", "--task-id", "b", "--session", "by-hand")).rejects.toMatchObject({
    code: "HISTORY_REQUIRED",
  })
})

it("finds words in any order and lists the exact phrase first, even from an older conversation", async () => {
  talk(join(home, "old"), "o", "we signed the\nrelay token yesterday")
  talk(join(home, "new"), "n", "token rotation for the relay", "only the relay here")
  const run = rove([own("new"), own("old")])

  const found = (await run("search", "--query", "relay token")) as SearchResult
  expect(found.matches.map((hit) => hit.snippet)).toEqual([
    "we signed the relay token yesterday",
    "token rotation for the relay",
  ])
  const one = (await run("search", "--query", "relay token", "--limit", "1")) as SearchResult
  expect(one.matches.map((hit) => hit.taskId)).toEqual(["old"])
  expect(one.truncated).toBe(true)
})
