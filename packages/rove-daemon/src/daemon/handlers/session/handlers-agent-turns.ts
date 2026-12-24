import { optionalBoolean, optionalNumber, optionalString } from "../handler-validators.ts"
import type { DaemonRequestHandler } from "../handlers.ts"

export const AGENT_TURN_HANDLERS: readonly DaemonRequestHandler[] = [
  {
    name: "agentTurn.list",
    handle(payload, ctx) {
      const taskId = optionalString(payload, "taskId")
      if (optionalBoolean(payload, "conversations")) return { turns: ctx.agentTurns?.conversations(taskId) ?? [] }
      const repo = optionalString(payload, "repoRoot")
      const since = optionalNumber(payload, "since")
      const limit = optionalNumber(payload, "limit")
      return {
        turns:
          ctx.agentTurns?.list({
            ...(taskId ? { taskId } : {}),
            ...(repo ? { repo } : {}),
            ...(since !== undefined ? { since } : {}),
            ...(limit !== undefined ? { limit } : {}),
          }) ?? [],
      }
    },
  },
  {
    name: "taskOutcome.list",
    async handle(payload, ctx) {
      return { outcomes: (await ctx.outcomes?.list(optionalNumber(payload, "since"))) ?? [] }
    },
  },
]
