/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { AttentionInboxItem, TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import type { KVContext } from "../../src/tui-react/context/kv"
import { AttentionInboxPane } from "../../src/tui-react/workspace/inbox/AttentionInboxPane"
import { renderComponent } from "./harness"

const KNOWN_OVERSIZED = new Map<string, string>([
  ["⌛", "U+231B — emoji property; AppleColorEmoji at 2.13 cells"],
  ["◌", "U+25CC — absent from FiraCode/SF Mono; HiraginoSans at 1.62 cells"],
  ["✕", "U+2715 — dingbat block; ZapfDingbats at 1.24 cells"],
  ["★", "U+2605 — HiraginoSans at 1.62 cells"],
  ["⚠", "U+26A0 — HiraginoSans at 1.62 cells"],
])

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id: toTaskId(id),
    title: id,
    repo: "/repos/rove",
    branch: `feat/${id}`,
    worktreePath: `/wt/${id}`,
    kind: "task",
    status: "in_progress",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...over,
  }
}

function item(taskId: string, state: AttentionInboxItem["state"]): AttentionInboxItem {
  return { taskId, tabId: null, state, unread: true, at: Date.UTC(2026, 7, 1) }
}

function stubKv(): KVContext {
  const store: Record<string, unknown> = {}
  return {
    ready: true,
    store,
    signal: <T,>(name: string, defaultValue: T) => {
      const read = () => (store[name] ?? defaultValue) as T
      const write = (next: T) => {
        store[name] = next
      }
      return [read, write] as const
    },
    get: (key: string, defaultValue?: unknown) => store[key] ?? defaultValue,
    set: (key: string, value: unknown) => {
      store[key] = value
    },
    update: () => true,
    setQuiet: (key: string, value: unknown) => {
      store[key] = value
    },
    flush: () => true,
    clear: () => true,
    reload: () => ({ ok: true, changed: 0 }),
    follow: () => {},
    onWriteError: () => () => {},
  }
}

function badgeRows(frame: string, glyphs: readonly string[]): string[] {
  return frame.split("\n").filter((line) => glyphs.some((glyph) => line.includes(glyph)))
}

const STATES = ["turn_complete", "permission_needed", "error", "rate_limited"] as const

test("every Inbox state badge renders in a single grid cell", async () => {
  const tasks = STATES.map((state, index) => task(`t${index}`, { title: `task ${state}` }))
  const items = STATES.map((state, index) => item(`t${index}`, state))
  const { frame } = await renderComponent(
    <AttentionInboxPane
      items={items}
      tasks={tasks}
      kv={stubKv()}
      onOpen={() => {}}
      onOpenTask={() => {}}
      onDelete={() => {}}
      onClose={() => {}}
    />,
    { width: 80, height: 30 },
  )
  const captured = await frame()

  expect([...KNOWN_OVERSIZED].filter(([glyph]) => captured.includes(glyph))).toEqual([])

  const lines = captured.replace(/\n$/, "").split("\n")
  expect(lines.length).toBeGreaterThan(0)
  expect(lines.filter((line) => [...line].length !== 80)).toEqual([])

  const badges = badgeRows(captured, ["✓", "?", "×", "◷"])
  expect(badges.length).toBeGreaterThan(0)
})

test("a running RECENT row animates with a braille frame, never a badge glyph", async () => {
  const running = task("r0", { title: "running task" })
  const engineStates = new Map<string, TaskEngineState>([
    ["r0", { state: "running", at: Date.UTC(2026, 7, 1), vendor: "claude" } as TaskEngineState],
  ])
  const { frame } = await renderComponent(
    <AttentionInboxPane
      items={[]}
      tasks={[running]}
      kv={stubKv()}
      selectedId={null}
      engineStates={engineStates}
      onOpen={() => {}}
      onOpenTask={() => {}}
      onDelete={() => {}}
      onClose={() => {}}
    />,
    { width: 80, height: 20 },
  )
  const captured = await frame()
  expect(["✓", "?", "×", "◷", ...KNOWN_OVERSIZED.keys()].filter((glyph) => captured.includes(glyph))).toEqual([])
})
