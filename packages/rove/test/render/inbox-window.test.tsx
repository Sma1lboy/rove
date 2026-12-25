/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import { TextAttributes } from "@opentui/core"
import type { AttentionInboxItem, WorktreeChangesMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Task, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect } from "react"
import type { KVContext } from "../../src/tui-react/context/kv"
import { useDialog } from "../../src/tui-react/ui/dialog"
import { AttentionInboxPane } from "../../src/tui-react/workspace/inbox/AttentionInboxPane"
import { writeInboxVisit } from "../../src/tui-react/workspace/inbox/inbox-visits"
import { act, renderComponent, settle } from "./harness"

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
  return { taskId, tabId: null, state, unread: true, at: Date.now() - 60_000 }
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
    update: (key: string, mutate: (current: unknown) => unknown) => {
      store[key] = mutate(store[key])
      return true
    },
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

async function pane(
  items: AttentionInboxItem[],
  tasks: Task[],
  size: { width: number; height: number },
  worktreeChanges?: WorktreeChangesMap,
): Promise<string> {
  const { frame } = await renderComponent(
    <AttentionInboxPane
      items={items}
      tasks={tasks}
      worktreeChanges={worktreeChanges}
      kv={stubKv()}
      onOpen={() => {}}
      onOpenTask={() => {}}
      onDelete={() => {}}
      onClose={() => {}}
    />,
    size,
  )
  return await frame()
}

test("clipped cards surface as +N more instead of vanishing", async () => {
  const tasks = Array.from({ length: 9 }, (_, index) => task(`t${index}`))
  const items = tasks.map((entry) => item(entry.id, "turn_complete"))
  const text = await pane(items, tasks, { width: 80, height: 40 })
  expect(text).toContain("+3 more")
})

function InDialog(props: { items: AttentionInboxItem[]; tasks: Task[] }) {
  const dialog = useDialog()
  // biome-ignore lint/correctness/useExhaustiveDependencies: mount-once setup.
  useEffect(() => {
    dialog.replace(() => (
      <AttentionInboxPane
        {...props}
        kv={stubKv()}
        onOpen={() => {}}
        onOpenTask={() => {}}
        onDelete={() => {}}
        onClose={() => {}}
      />
    ))
  }, [])
  return null
}

test("every card keeps both its lines in an 80x24 terminal", async () => {
  const tasks = Array.from({ length: 9 }, (_, index) => task(`t${index}`))
  const items = tasks.slice(0, 5).map((entry) => item(entry.id, "turn_complete"))
  const { frame, mockInput } = await renderComponent(<InDialog items={items} tasks={tasks} />, {
    width: 80,
    height: 24,
    providers: { dialog: true },
  })
  await settle()
  const reached = new Set<string | undefined>()
  for (const _ of tasks) {
    const text = await frame()
    const lines = text.split("\n")
    const titles = lines.flatMap((line, index) => (/^[ ▌]*t\d\b/.test(line) ? [index] : []))
    expect(titles.length).toBeGreaterThan(1)
    for (const index of titles) expect(lines[index - 1]).toMatch(/^[ ▌]*rove /)
    reached.add(text.match(/▌ (t\d)\b/)?.[1])
    expect(text).toContain("d handle")
    await act(async () => mockInput.pressKey("j"))
    await settle()
  }
  expect([...reached].sort()).toEqual(tasks.map(({ id }) => String(id)))
})

test("a card says what the session delivered and how much it changed", async () => {
  const done = task("t-done", {
    report: { summary: "login fixed\nlong detail", at: "2026-08-01T00:00:00.000Z" },
    prStatus: { additions: 42, deletions: 7 } as Task["prStatus"],
  })
  const text = await pane([item("t-done", "turn_complete")], [done], { width: 80, height: 30 })
  expect(text).toMatch(/t-done · login fixed +\+42 −7/)
  expect(text).not.toContain("long detail")
  const unpushed = { ...done, prStatus: undefined, worktreePath: "/wt/done" }
  const changes = new Map([["/wt/done", { added: 2, deleted: 1 }]])
  const local = await pane([item("t-done", "turn_complete")], [unpushed], { width: 80, height: 30 }, changes)
  expect(local).toMatch(/login fixed +3 files/)
})

test("the clear hint dims on a RECENT row — only attention rows are dismissible", async () => {
  const tasks = [task("t-att"), task("t-recent")]
  const items = [item("t-att", "turn_complete")]
  const kv = stubKv()
  writeInboxVisit(kv, { taskId: toTaskId("t-recent"), tabId: null, at: Date.now() - 30_000 })
  const { mockInput, spans } = await renderComponent(
    <AttentionInboxPane
      items={items}
      tasks={tasks}
      kv={kv}
      onOpen={() => {}}
      onOpenTask={() => {}}
      onDelete={() => {}}
      onClose={() => {}}
    />,
    { width: 80, height: 30 },
  )

  const clearHintAttrs = async (): Promise<number> => {
    const hint = (await spans()).lines.flatMap((line) => line.spans).find((span) => span.text.includes("d handle"))
    expect(hint).toBeDefined()
    return hint?.attributes ?? 0
  }

  expect((await clearHintAttrs()) & TextAttributes.DIM).toBe(0)
  mockInput.pressKey("j")
  await settle()
  expect((await clearHintAttrs()) & TextAttributes.DIM).not.toBe(0)
})

test("d leaves open decisions and pending handoffs intact", async () => {
  const decision = (undelivered: boolean): AttentionInboxItem => ({
    ...item("t-att", "decision_needed"),
    detail: { gate: { id: "g-1", question: "Ship?", options: [], ...(undelivered ? { undelivered } : {}) } },
  })
  const pressD = async (gateRow: AttentionInboxItem): Promise<AttentionInboxItem[]> => {
    const deleted: AttentionInboxItem[] = []
    const { mockInput } = await renderComponent(
      <AttentionInboxPane
        items={[gateRow]}
        tasks={[task("t-att")]}
        kv={stubKv()}
        onOpen={() => {}}
        onOpenTask={() => {}}
        onDelete={(row) => deleted.push(row)}
        onClose={() => {}}
      />,
      { width: 80, height: 30 },
    )
    mockInput.pressKey("d")
    await settle()
    return deleted
  }
  expect(await pressD(decision(true))).toHaveLength(0)
  expect(await pressD(decision(false))).toHaveLength(0)
})
