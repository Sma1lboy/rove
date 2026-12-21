import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonRpcClient } from "@sma1lboy/rove-daemon/client/rpc.ts"
import type { DispatchRuntime } from "@sma1lboy/rove-daemon/daemon/automations/automation-dispatch.ts"
import { AutomationsStore } from "@sma1lboy/rove-daemon/daemon/automations/automations-store.ts"
import type { Automation, DaemonTask } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { Delivery } from "@sma1lboy/rove-daemon/daemon/contracts/delivery-contracts.ts"
import type { ArmDeliveryInput } from "@sma1lboy/rove-daemon/daemon/stores/deliveries-store.ts"

export const NOW = new Date(2026, 6, 31, 10, 0, 0).getTime()
export const HOUR = 3_600_000
export const REPO = process.cwd()

export function automation(overrides: Partial<Automation> = {}): Automation {
  return {
    id: "auto-1",
    name: "audit",
    repo: REPO,
    prompt: "run the audit",
    schedule: "0 9 * * *",
    enabled: true,
    nextRunAt: new Date(NOW).toISOString(),
    missedRunGraceMinutes: 60,
    createdAt: new Date(NOW - 30 * 24 * HOUR).toISOString(),
    updatedAt: new Date(NOW - 30 * 24 * HOUR).toISOString(),
    ...overrides,
  }
}

export async function tempStore(now = () => NOW): Promise<AutomationsStore> {
  const dir = mkdtempSync(join(tmpdir(), "rove-automation-runner-"))
  const store = new AutomationsStore(join(dir, "automations.json"), now)
  await store.init()
  return store
}

export const link = {} as DaemonRpcClient

export function fakeDeliveries() {
  const armed: ArmDeliveryInput[] = []
  const cancelled: string[] = []
  const tabs = new Map<string, string>()
  return {
    armed,
    cancelled,
    tabs,
    store: {
      arm: async (input: ArmDeliveryInput) => {
        armed.push(input)
        return { ...input, id: `d-${armed.length}`, at: "", status: "awaiting" } as Delivery
      },
      cancel: async (id: string) => {
        cancelled.push(id)
        return true
      },
      setTab: async (id: string, tabId: string) => {
        tabs.set(id, tabId)
        return undefined
      },
    },
  }
}

export function fakeDeps(args: {
  store: AutomationsStore
  createTask?: (input: unknown) => Promise<DaemonTask>
  start?: DispatchRuntime["startTaskSessionWithPrompt"]
  tasks?: Record<string, DaemonTask>
  deliver?: DispatchRuntime["deliverPromptToLiveEngineDetailed"]
  deliverTab?: DispatchRuntime["deliverPromptToLiveEngineTabDetailed"]
}) {
  const created: unknown[] = []
  const openedDirs: unknown[] = []
  const deliveries = fakeDeliveries()
  const prompts: string[] = []
  const delivered: string[] = []
  const episodes = new Map<string, { name: string; status: string; error?: string; taskId: string | null }>()
  const inbox = {
    recordPromptDeferred: async () => {},
    recordRoutineFailure: async (
      routine: { automationId: string; name: string; status: string; error?: string },
      taskId: string | null,
    ) => {
      episodes.set(routine.automationId, { ...routine, taskId })
    },
    deleteRoutineEpisode: async (automationId: string) => {
      episodes.delete(automationId)
    },
  }
  return {
    created,
    openedDirs,
    prompts,
    delivered,
    episodes,
    inbox,
    deliveries,
    deps: {
      store: args.store,
      deliveries: deliveries.store,
      inbox,
      orch: {
        createTask:
          args.createTask ??
          (async (input: unknown) => {
            created.push(input)
            return { id: "task-1" } as DaemonTask
          }),
        openDirectoryTask: async (input: unknown) => {
          openedDirs.push(input)
          return { id: "task-dir-1" } as DaemonTask
        },
        getTask: (id: string) => args.tasks?.[id],
      },
      runtime: {
        deliverPromptToLiveEngineTabDetailed:
          args.deliverTab ??
          (async (target: { tabId: string }) => ({ outcome: "delivered" as const, tabId: target.tabId })),
        startTaskSessionWithPrompt:
          args.start ??
          (async (_l: DaemonRpcClient, _id: string, prompt: string) => {
            prompts.push(prompt)
            return { started: true }
          }),
        deliverPromptToLiveEngineDetailed:
          args.deliver ??
          (async (_task: unknown, prompt: string) => {
            delivered.push(prompt)
            return { outcome: "delivered" as const, tabId: "tab-1" }
          }),
      },
      link,
      now: () => NOW,
    },
  }
}
