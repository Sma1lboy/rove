import { BridgeError } from "../../transport/protocol.ts"
import { flag, optOneOf, tabId, taskId } from "../args.ts"
import { optEffort, optModel } from "../tasks/tasks-shared.ts"
import type { OpTable } from "../types.ts"

export const tabEngineOps: OpTable = {
  "tab.setEngine": {
    kind: "write",
    destructive: false,
    wraps: "rove api tab-engine (a running session's model and reasoning level; '' goes back to the engine's default)",
    async run(a, { api }) {
      const pins = [
        ...(a.model === undefined ? [] : [flag("model", optModel(a) ?? "")]),
        ...(a.effort === undefined ? [] : [flag("effort", optEffort(a) ?? "")]),
      ]
      if (pins.length === 0) throw new BridgeError("BAD_ARGS", "pass model, effort or both")
      const when = optOneOf(a, "when", ["after-turn", "idle", "now"] as const)
      return api.verb("tab-engine", [
        flag("task-id", taskId(a)),
        flag("tab", tabId(a)),
        ...pins,
        ...(when ? [flag("when", when)] : []),
      ])
    },
  },
}
