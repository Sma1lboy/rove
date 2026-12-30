import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { errorWithHint } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { pinnedTabSpec } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { DEFAULT_TASK_VENDOR, type Task } from "@sma1lboy/rove-core/types/task.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { EnginePick, RunningEngine } from "../../../tui/lib/task-actions"
import { remoteTaskOf } from "../hub-singleton.ts"
import { tabsByTask } from "../tabs/terminal-tabs-shared"

type T = (key: string, params?: Record<string, string | number>) => string

export async function changeEngineAction(deps: {
  readonly call: () => Promise<unknown>
  readonly notifyError: (message: string, opts?: ToastOptions) => void
  readonly t: T
}): Promise<void> {
  try {
    await deps.call()
  } catch (err) {
    deps.notifyError(deps.t("tasks.toast.switchEngineFailed", { error: errorWithHint(err) }), { key: "change-engine" })
  }
}

export function runningEngineOf(
  deps: {
    readonly orchestrator: RemoteOrchestrator
    readonly notifyError: (message: string, opts?: ToastOptions) => void
    readonly t: T
  },
  task: Task,
): RunningEngine | undefined {
  const id = String(task.id)
  const state = tabsByTask.get(id)
  if (!state || runsBot(task.connector) || remoteTaskOf(id)) return undefined
  const engines = state.tabs.filter((tab): tab is EngineTab => tab.kind === "engine")
  const tab = engines.find((row) => row.id === state.activeId) ?? engines[0]
  if (!tab) return undefined
  const own = pinnedTabSpec(tab, task)
  const preset = getCustomEngineIds().find((known) => known === tab.engineCommand)
  const vendor = preset ?? tab.vendor ?? task.vendor ?? DEFAULT_TASK_VENDOR
  const from = { model: own ? own.model : task.model, modelEffort: own ? own.effort : task.modelEffort }
  const change = ({ model = "", effort = "" }: EnginePick) =>
    changeEngineAction({
      ...deps,
      call: async () => {
        const { invokeVerb } = await import("@sma1lboy/rove-api/cli/api-cmd.ts")
        const argv = [
          `--task-id=${id}`,
          `--tab=${tab.id}`,
          ...(model === (from.model ?? "") ? [] : [`--model=${model}`]),
          ...(effort === (from.modelEffort ?? "") ? [] : [`--effort=${effort}`]),
        ]
        await invokeVerb("tab-engine", argv, { client: deps.orchestrator.rpc })
      },
    })
  return { vendor, ...from, change }
}
