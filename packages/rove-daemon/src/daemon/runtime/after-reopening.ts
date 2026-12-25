import { rowReopening } from "../stores/tabs-ops.ts"
import type { TabsStore } from "../stores/tabs-store.ts"
import type { DaemonRuntimeAdapter } from "./runtime.ts"

const LOOK_MS = 200

export function afterReopening(
  runtime: DaemonRuntimeAdapter,
  tabs: () => Pick<TabsStore, "get"> | undefined,
): DaemonRuntimeAdapter {
  const reopened = async (taskId: string, tabId?: string): Promise<void> => {
    const closed = () =>
      tabs()
        ?.get(taskId)
        .state?.tabs.some((tab) => (!tabId || tab.id === tabId) && rowReopening(tab))
    while (closed()) await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
  }
  const waits: Pick<
    DaemonRuntimeAdapter,
    "deliverPromptToLiveEngine" | "deliverPromptToLiveEngineDetailed" | "deliverPromptToLiveEngineTabDetailed"
  > = {
    deliverPromptToLiveEngine: async (task, prompt) => {
      await reopened(task.id)
      return runtime.deliverPromptToLiveEngine(task, prompt)
    },
    deliverPromptToLiveEngineDetailed: async (task, prompt) => {
      await reopened(task.id)
      return runtime.deliverPromptToLiveEngineDetailed(task, prompt)
    },
    deliverPromptToLiveEngineTabDetailed: async (target, prompt) => {
      await reopened(target.id, target.tabId)
      return runtime.deliverPromptToLiveEngineTabDetailed(target, prompt)
    },
  }
  return Object.assign(Object.create(runtime), waits)
}
