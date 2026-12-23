import { vendorsWithTurnReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import { RECEIPT_TURNS, type TurnRecord, receiptOf } from "@sma1lboy/rove-core/usage-stats/receipt.ts"
import { BridgeError, optInt } from "../../transport/protocol.ts"
import { flag } from "../args.ts"
import type { Args, BridgeApi, OpTable } from "../types.ts"

const DAYS = 14

const daysOf = (args: Args) => optInt(args, "sinceDays", 1, 365) ?? DAYS

async function readVerb<T>(api: BridgeApi, name: string, argv: readonly string[]): Promise<T> {
  try {
    return await api.verb<T>(name, argv)
  } catch (err) {
    console.error(`[rove-bridge] usage ${name} failed: ${err instanceof Error ? err.message : String(err)}`)
    throw new BridgeError("USAGE_UNREADABLE", "recorded use could not be read")
  }
}

export const usageReceiptOps: OpTable = {
  "usage.receipt": {
    kind: "read",
    destructive: false,
    wraps: "rove api agent-turns, summed per day and per engine and model",
    async run(args, { api }) {
      const days = daysOf(args)
      const { turns } = await readVerb<{ turns: readonly TurnRecord[] }>(api, "agent-turns", [
        flag("since-days", days),
        flag("limit", RECEIPT_TURNS),
      ])
      return { ...receiptOf(turns, Date.now(), days), readers: vendorsWithTurnReader() }
    },
  },
  "usage.outcomes": {
    kind: "read",
    destructive: false,
    wraps: "rove api digest (its outcomes only)",
    async run(args, { api }) {
      const { outcomes } = await readVerb<{ outcomes?: unknown }>(api, "digest", [flag("since-days", daysOf(args))])
      return { outcomes }
    },
  },
}
