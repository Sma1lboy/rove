import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { errorWithHint } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { TOAST_DURATION_MS, type ToastOptions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { getCustomEngineIds } from "@sma1lboy/rove-core/state/repos/repos.ts"
import { pinnedTabSpec } from "@sma1lboy/rove-core/tabs/terminal-tab-argv.ts"
import type { EngineTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { DEFAULT_TASK_VENDOR, type Task } from "@sma1lboy/rove-core/types/task.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { EnginePick, RunningEngine } from "../../../tui/lib/task-actions"
import type { DialogContext } from "../../ui/dialog"
import { DialogChoice } from "../../ui/dialog-choice"
import { remoteTaskOf } from "../hub-singleton.ts"
import { tabsByTask } from "../tabs/terminal-tabs-shared"

const SAY_AFTER_MS = 400

type When = "idle" | "after-turn" | "now"
type Applied = "now" | "after-turn" | "next-start"
type T = (key: string, params?: Record<string, string | number>) => string

export async function changeEngineAction(deps: {
  readonly call: (when: When) => Promise<Applied>
  readonly askWhen: () => Promise<"after-turn" | "now" | undefined>
  readonly pick: string
  readonly notifyInfo: (message: string, opts?: ToastOptions) => void
  readonly notifyError: (message: string, opts?: ToastOptions) => void
  readonly t: T
}): Promise<void> {
  const { pick, notifyInfo, notifyError, t } = deps
  const key = "change-engine"
  const say = (state: string, silent = false) =>
    notifyInfo(pick, { key, silent, body: t(`tasks.changeEngine.applied.${state}`) })
  const call = async (when: When): Promise<Applied> => {
    const applying = () => say("applying", true)
    const first = setTimeout(applying, SAY_AFTER_MS)
    const again = setInterval(applying, TOAST_DURATION_MS)
    return deps.call(when).finally(() => {
      clearTimeout(first)
      clearInterval(again)
    })
  }
  try {
    const applied = await call("idle").catch(async (err) => {
      if ((err as { code?: unknown } | null)?.code !== "TASK_BUSY") throw err
      const when = await deps.askWhen()
      return when && call(when)
    })
    if (applied) say(applied)
  } catch (err) {
    notifyError(t("tasks.toast.switchEngineFailed", { error: errorWithHint(err) }), { key })
  }
}

export function runningEngineOf(
  deps: {
    readonly orchestrator: RemoteOrchestrator
    readonly dialog: DialogContext
    readonly notifyInfo: (message: string, opts?: ToastOptions) => void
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
  const { t, dialog } = deps
  const from = { model: own ? own.model : task.model, modelEffort: own ? own.effort : task.modelEffort }
  const change = ({ model = "", effort = "" }: EnginePick) =>
    changeEngineAction({
      ...deps,
      pick: [engineDisplayName(vendor), model, effort].filter(Boolean).join(" · "),
      call: async (when) => {
        const { invokeVerb } = await import("@sma1lboy/rove-api/cli/api-cmd.ts")
        const argv = [
          `--task-id=${id}`,
          `--tab=${tab.id}`,
          ...(model === (from.model ?? "") ? [] : [`--model=${model}`]),
          ...(effort === (from.modelEffort ?? "") ? [] : [`--effort=${effort}`]),
          `--when=${when}`,
        ]
        const reply = await invokeVerb("tab-engine", argv, { client: deps.orchestrator.rpc })
        return (reply as { applied: Applied }).applied
      },
      askWhen: () =>
        DialogChoice.show<"after-turn" | "now">(dialog, {
          title: t("tasks.changeEngine.busyTitle"),
          message: t("tasks.changeEngine.busyNote"),
          options: [
            { value: "after-turn", label: t("tasks.changeEngine.afterTurn") },
            { value: "now", label: t("tasks.changeEngine.now"), danger: true },
          ],
        }),
    })
  return { vendor, ...from, change }
}
