import type { Orchestrator } from "@sma1lboy/rove-core/orchestrator/core.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { DaemonActivityRegistry } from "@sma1lboy/rove-daemon/daemon/activity/activity-registry.ts"
import type { AutomationsStore } from "@sma1lboy/rove-daemon/daemon/automations/automations-store.ts"
import { CheckpointQueue } from "@sma1lboy/rove-daemon/daemon/checkpoints/checkpoint-queue.ts"
import type { CellPixelSize } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { GraphicsImageIds } from "@sma1lboy/rove-daemon/daemon/infra/graphics-ids.ts"
import type { QuotaUsageCache } from "@sma1lboy/rove-daemon/daemon/quota/quota-usage-cache.ts"
import type { DaemonEventBus } from "@sma1lboy/rove-daemon/daemon/runtime/event-bus.ts"
import {
  type DaemonHandlerContext,
  createDaemonHandlerRegistry,
  dispatchDaemonRequest,
} from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import type { AttentionInboxStore } from "@sma1lboy/rove-daemon/daemon/stores/attention-inbox.ts"
import type { DeliveriesStore } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"
import type { GatesStore } from "@sma1lboy/rove-daemon/daemon/stores/gates-store.ts"
import type { IssuesStore } from "@sma1lboy/rove-daemon/daemon/stores/issues-store.ts"
import type { FieldNote, NotesStore } from "@sma1lboy/rove-daemon/daemon/stores/notes-store.ts"
import { TabCloseBroker } from "@sma1lboy/rove-daemon/daemon/stores/tab-close-broker.ts"
import type { WorkItemCache } from "@sma1lboy/rove-daemon/daemon/stores/work-items.ts"
import { RowTokenStore } from "@sma1lboy/rove-daemon/daemon/tasks/row-tokens.ts"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"

export interface RecordedHandlerEffects {
  readonly published: Array<{ channel: string; payload: unknown }>
  readonly reported: Array<{ taskId: string; kind: string; detail?: unknown }>
  readonly issueCalls: Array<{ method: string; repo: unknown; op?: unknown }>
  readonly noteCalls: Array<{ method: string; repo: unknown; note?: unknown }>
  readonly cleared: string[]
  readonly clearedTabs: Array<{ taskId: string; tabId: string }>
  readonly inboxRecords: Array<{ taskId: string; kind: string; detail?: unknown; tabId?: string }>
  readonly inboxDeleted: Array<{ taskId: string; tabId: string | null; at?: number }>
  readonly inboxRead: Array<{ taskId: string; tabId: string | null; at: number }>
  readonly inboxTaskDeleted: string[]
  readonly deletions: string[]
  stopped: number
  stopReasons: string[]
  idleReevaluations: number
}

export function fakeCtx(orch: Record<string, unknown> = {}): {
  ctx: DaemonHandlerContext
  rec: RecordedHandlerEffects
} {
  const rec: RecordedHandlerEffects = {
    published: [],
    reported: [],
    issueCalls: [],
    noteCalls: [],
    cleared: [],
    clearedTabs: [],
    inboxRecords: [],
    inboxDeleted: [],
    inboxRead: [],
    inboxTaskDeleted: [],
    deletions: [],
    stopped: 0,
    stopReasons: [],
    idleReevaluations: 0,
  }
  const ctx: DaemonHandlerContext = {
    runtime: daemonRuntime,
    orch: {
      listTasks: () => [],
      getTask: () => undefined,
      canCheckpoint: () => false,
      ...orch,
    } as unknown as Orchestrator,
    bus: {
      latest: () => undefined,
      publish: (channel: string, payload: unknown) => rec.published.push({ channel, payload }),
      snapshot: () => rec.published.map(({ channel, payload }) => ({ channel, payload })),
    } as unknown as DaemonEventBus,
    activity: {
      report: (taskId: string, kind: string, detail?: unknown) => rec.reported.push({ taskId, kind, detail }),
      clearTask: (taskId: string) => rec.cleared.push(taskId),
      clearTab: (taskId: string, tabId: string) => rec.clearedTabs.push({ taskId, tabId }),
    } as unknown as DaemonActivityRegistry,
    inbox: {
      snapshot: () => (orch.inboxItems as unknown[] | undefined) ?? [],
      publish: () => {},
      record: (taskId: string, kind: string, detail?: unknown, tabId?: string) => {
        rec.inboxRecords.push({ taskId, kind, detail, tabId })
        return Promise.resolve()
      },
      deleteEpisode: (taskId: string, tabId: string | null, at?: number) => {
        rec.inboxDeleted.push({ taskId, tabId, ...(at !== undefined ? { at } : {}) })
        return Promise.resolve(true)
      },
      markRead: (taskId: string, tabId: string | null, at: number) => {
        rec.inboxRead.push({ taskId, tabId, at })
        return Promise.resolve(true)
      },
      deleteTask: (taskId: string) => {
        rec.inboxTaskDeleted.push(taskId)
        return Promise.resolve()
      },
      deleteTaskBestEffort: (taskId: string) => {
        rec.inboxTaskDeleted.push(taskId)
        return Promise.resolve()
      },
    } as unknown as AttentionInboxStore,
    deliveries: {
      awaitingFor: () => undefined,
      awaitingOn: () => [],
      endReportedTurns: () => Promise.resolve([]),
      noteTurnStart: () => Promise.resolve(),
      dismiss: () => Promise.resolve(undefined),
    } as unknown as DeliveriesStore,
    gates: { withdrawTask: () => Promise.resolve(), list: () => [] } as unknown as GatesStore,
    deletions: {
      enqueue: (taskId: string) => rec.deletions.push(taskId),
    },
    checkpoints: new CheckpointQueue(),
    quotaUsage: {
      peek: () => null,
      get: () => Promise.resolve(null),
      refreshIfDue: () => Promise.resolve(),
    } as unknown as QuotaUsageCache,
    issues: {
      list: async (repo: unknown) => {
        rec.issueCalls.push({ method: "list", repo })
        return { repoRoot: String(repo), exists: false, nextId: 1, issues: [] }
      },
      mutate: async (repo: unknown, op: unknown) => {
        rec.issueCalls.push({ method: "mutate", repo, op })
        return { repoRoot: String(repo), exists: true, nextId: 2, issues: [] }
      },
      unlinkTask: async (repo: unknown, taskId: unknown) => {
        rec.issueCalls.push({ method: "unlinkTask", repo, op: { taskId } })
        return { repoRoot: String(repo), exists: true, nextId: 2, issues: [] }
      },
    } as unknown as IssuesStore,
    notes: {
      list: async (repo: unknown) => {
        rec.noteCalls.push({ method: "list", repo })
        return (orch.notes as FieldNote[] | undefined) ?? []
      },
      append: async (repo: unknown, note: unknown) => {
        rec.noteCalls.push({ method: "append", repo, note })
        if (orch.noteAppendThrows) throw new Error("disk on fire")
      },
    } as unknown as NotesStore,
    automations: {
      getRun: () => undefined,
      list: () => [],
      get: () => undefined,
      runsFor: () => [],
      hasEnabled: () => false,
      openRunCount: () => 0,
      create: async (input: unknown) => input,
      update: async () => null,
      delete: async () => false,
      recordRun: async (input: unknown) => input,
      advanceNextRun: async () => null,
      markSessionCompacted: async () => {},
    } as unknown as AutomationsStore,
    workItems: { list: async () => [], clear: () => {} } as unknown as WorkItemCache,
    selfLink: { request: async () => ({}) } as unknown as DaemonRpcClient,
    tabCloses: new TabCloseBroker(),
    graphics: new GraphicsImageIds(),
    rowTokens: new RowTokenStore({
      publish: (channel: string, payload: unknown) => rec.published.push({ channel, payload }),
      // biome-ignore lint/suspicious/noExplicitAny: one narrow test-double seam.
    } as any),
    daemon: {
      startedAt: new Date("2026-06-01T00:00:00.000Z"),
      socketPath: "/tmp/fake/daemon.sock",
      pid: 4242,
      guiCount: () => 1,
      guiCellSizes: () => (orch.guiCellSizes as CellPixelSize[] | undefined) ?? [{ width: 16, height: 34 }],
      clientCount: () => 1,
      stopSoon: async (reason?: string) => {
        rec.stopped++
        rec.stopReasons.push(reason ?? "")
      },
      reevaluateIdle: () => {
        rec.idleReevaluations++
      },
    },
    clientId: 7,
  }
  return { ctx, rec }
}

export const TASK: Task = {
  id: "t1",
  title: "demo task",
  repo: "/repo",
  branch: "rove/demo",
  worktreePath: "/repo/.rove/worktrees/demo",
  kind: "task",
  status: "in_progress",
  pinned: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
} as Task

export const SERIALIZED_TASK = {
  id: "t1",
  title: "demo task",
  repo: "/repo",
  branch: "rove/demo",
  worktreePath: "/repo/.rove/worktrees/demo",
  kind: "task",
  status: "in_progress",
  pinned: false,
  vendor: undefined,
  prStatus: undefined,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
}

export function dispatch(name: string, payload: unknown, ctx: DaemonHandlerContext): Promise<unknown> {
  return dispatchDaemonRequest(createDaemonHandlerRegistry(), name, payload, ctx)
}
