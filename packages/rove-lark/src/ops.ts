import { setTimeout as delay } from "node:timers/promises"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { loadContext } from "@sma1lboy/rove-api/cli/api/handlers/task/handlers-context.ts"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { ApiError } from "@sma1lboy/rove-api/cli/api/verbs/types.ts"
import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { botSession } from "@sma1lboy/rove-core/connectors/bot-entry.ts"
import type { LarkOps } from "./bridge.ts"

const STATUS_TASK_LIMIT = 500
const REVIVE_WAIT_MS = 5_000
const REVIVE_POLL_MS = 200
const REVIVABLE_CODES = new Set(["ENGINE_NOT_RUNNING", "TAB_NOT_FOUND"])

export interface CreateLarkOpsOptions {
  readonly invoke?: typeof invokeVerb
  readonly reviveWaitMs?: number
  readonly revivePollMs?: number
}

export function createLarkOps(client: DaemonRpc, options: CreateLarkOpsOptions = {}): LarkOps {
  const invoke = options.invoke ?? invokeVerb
  const reviveWaitMs = options.reviveWaitMs ?? REVIVE_WAIT_MS
  const revivePollMs = options.revivePollMs ?? REVIVE_POLL_MS
  return {
    botSession: (botId) => botSession(client, botId),
    notify: async (text) => {
      await invoke("notify", ["--title", text, "--kind", "error"], { client })
    },
    send: async (taskId, tab, prompt) => {
      const deliver = () =>
        invoke("send", ["--task-id", taskId, "--tab", tab, "--respawn", "--plain", "--prompt", prompt], { client })
      try {
        await deliver()
        return
      } catch (err) {
        if (!(err instanceof ApiError) || !REVIVABLE_CODES.has(err.code)) throw err
      }
      await invoke("tab-revive", ["--task-id", taskId, "--tab", tab, "--restart-exited"], { client })
      const deadline = Date.now() + reviveWaitMs
      for (;;) {
        try {
          await deliver()
          return
        } catch (err) {
          if (!(err instanceof ApiError) || err.code !== "ENGINE_NOT_RUNNING" || Date.now() >= deadline) throw err
          await delay(revivePollMs, undefined, { ref: false })
        }
      }
    },
    taskRunning: async (taskId) => {
      const { payload } = await loadContext(client, defaultApiRuntime, { repo: null, limit: STATUS_TASK_LIMIT })
      return payload.tasks.find((t) => t.taskId === taskId)?.activity?.state === "running"
    },
  }
}
