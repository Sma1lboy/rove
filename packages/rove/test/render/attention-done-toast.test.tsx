/** @jsxImportSource @opentui/react */

import { expect, test } from "bun:test"
import type { AttentionInboxItem, TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { NotifyInput } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useState } from "react"
import type { KVContext } from "../../src/tui-react/context/kv"
import type { NotificationsContext } from "../../src/tui-react/context/notifications"
import { useAttention } from "../../src/tui-react/workspace/inbox/use-attention"
import { act, renderComponent } from "./harness"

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

function notifSpy(): { notif: NotificationsContext; calls: NotifyInput[] } {
  const calls: NotifyInput[] = []
  const notif = {
    toasts: [],
    unread: new Map(),
    notify: (input: NotifyInput) => {
      calls.push(input)
    },
    dismiss: () => {},
    markRead: () => {},
  }
  return { notif: notif as unknown as NotificationsContext, calls }
}

function task(id: string): Task {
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
  }
}

let pushEdge: () => void = () => {}

function AttentionScaleProbe(props: {
  tasks: Task[]
  notif: NotificationsContext
  next?: TaskEngineState
  asks?: AttentionInboxItem[]
}) {
  const [engineState, setEngineState] = useState<ReadonlyMap<string, TaskEngineState>>(
    () => new Map([["task-1", { state: "idle", at: 1 }]]),
  )
  const [inboxItems, setInboxItems] = useState<readonly AttentionInboxItem[]>([])
  useEffect(() => {
    pushEdge = () => {
      setEngineState(new Map([["task-1", props.next ?? { state: "turn_complete", at: 2 }]]))
      if (props.asks) setInboxItems(props.asks)
    }
  }, [props.next, props.asks])
  useAttention({
    tasks: props.tasks,
    engineState,
    inboxItems,
    selectedId: null,
    kv: stubKv(),
    notif: props.notif,
    openAttention: () => {},
    noTasksMessage: "none",
  })
  return null
}

test("an idle → turn_complete edge fires a done toast for that task", async () => {
  const { notif, calls } = notifSpy()
  const tasks = [task("task-1"), task("task-2"), task("task-3")]
  await renderComponent(<AttentionScaleProbe tasks={tasks} notif={notif} />, { width: 80, height: 24 })
  expect(calls).toHaveLength(0)

  await act(async () => {
    pushEdge()
  })
  await act(async () => {})
  expect(calls).toEqual([expect.objectContaining({ kind: "done", taskId: "task-1" })])
})

test("a session that stops on a question for the owner asks for you instead of reporting done", async () => {
  const { notif, calls } = notifSpy()
  const asks: AttentionInboxItem[] = [
    { taskId: "task-1", tabId: "tab-1", state: "decision_needed", unread: true, at: 2 },
  ]
  await renderComponent(<AttentionScaleProbe tasks={[task("task-1")]} notif={notif} asks={asks} />, {
    width: 80,
    height: 24,
  })
  await act(async () => {
    pushEdge()
  })
  await act(async () => {})
  expect(calls).toEqual([expect.objectContaining({ kind: "needs_input", taskId: "task-1" })])
})

test("an answer still waiting to reach the agent does not ask for you again", async () => {
  const { notif, calls } = notifSpy()
  const asks: AttentionInboxItem[] = [
    {
      taskId: "task-1",
      tabId: null,
      state: "decision_needed",
      unread: false,
      at: 2,
      detail: { gate: { id: "g-1", question: "Ship it?", options: [], undelivered: true } },
    },
  ]
  await renderComponent(
    <AttentionScaleProbe tasks={[task("task-1")]} notif={notif} asks={asks} next={{ state: "idle", at: 1 }} />,
    { width: 80, height: 24 },
  )
  await act(async () => {
    pushEdge()
  })
  await act(async () => {})
  expect(calls).toHaveLength(0)
})

test("a session archived or being deleted raises no alert when its engine stops", async () => {
  const shelved: Task[] = [
    { ...task("task-1"), archived: true },
    { ...task("task-1"), deletion: { phase: "running", force: false, requestedAt: "2026-08-01T00:00:00.000Z" } },
  ]
  for (const stopped of shelved) {
    const { notif, calls } = notifSpy()
    await renderComponent(<AttentionScaleProbe tasks={[stopped]} notif={notif} next={{ state: "dead", at: 2 }} />, {
      width: 80,
      height: 24,
    })
    await act(async () => {
      pushEdge()
    })
    await act(async () => {})
    expect(calls).toHaveLength(0)
  }
})

test("an unarchived session whose engine dies still raises an error alert", async () => {
  const { notif, calls } = notifSpy()
  await renderComponent(
    <AttentionScaleProbe tasks={[task("task-1")]} notif={notif} next={{ state: "dead", at: 2 }} />,
    {
      width: 80,
      height: 24,
    },
  )
  await act(async () => {
    pushEdge()
  })
  await act(async () => {})
  expect(calls).toEqual([expect.objectContaining({ kind: "error", taskId: "task-1" })])
})
