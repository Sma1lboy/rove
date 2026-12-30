import { switchText } from "@sma1lboy/rove-daemon/daemon/stores/prompt-queue-switch.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, optOneOf, tabId, taskId } from "../args.ts"
import { optEffort, optModel } from "../tasks/tasks-shared.ts"
import type { OpTable } from "../types.ts"

export const tabEngineOps: OpTable = {
  "tab.setEngine": {
    kind: "write",
    destructive: false,
    wraps:
      "daemon RPC queue.add with `restart` (a running session's model and reasoning level; '' goes back to the engine's default): it answers as soon as the change is held, picks made close together become one, and messages queued after it follow it. With `when`, or a daemon that does not hold it, rove api tab-engine",
    async run(a, { api }) {
      const pins = [
        ...(a.model === undefined ? [] : [flag("model", optModel(a) ?? "")]),
        ...(a.effort === undefined ? [] : [flag("effort", optEffort(a) ?? "")]),
      ]
      if (pins.length === 0) throw new BridgeError("BAD_ARGS", "pass model, effort or both")
      const [task, tab] = [taskId(a), tabId(a)]
      if (a.when === undefined) {
        const restart = {
          ...(a.model === undefined ? {} : { model: optModel(a) ?? "" }),
          ...(a.effort === undefined ? {} : { effort: optEffort(a) ?? "" }),
        }
        const held = { taskId: task, tabId: tab, text: switchText(restart), restart, held: true }
        const added = await api.rpc<{ queued: boolean; item?: { id: string } }>("queue.add", held)
        if (added.queued) return { taskId: task, tabId: tab, applied: "after-turn", queueId: added.item?.id }
      }
      const when = optOneOf(a, "when", ["after-turn", "idle", "now"] as const)
      return api.verb("tab-engine", [
        flag("task-id", task),
        flag("tab", tab),
        ...pins,
        ...(when ? [flag("when", when)] : []),
      ])
    },
  },
}
