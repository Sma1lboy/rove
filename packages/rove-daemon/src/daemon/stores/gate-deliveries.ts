import type { DaemonTask } from "../contracts/contracts.ts"
import { type Delivery, deliveryFooter } from "../contracts/delivery-contracts.ts"
import type { Gate } from "../contracts/gate-contracts.ts"
import type { DaemonHandlerContext } from "../handlers/handlers.ts"
import { deliveryDepsOf } from "../handlers/session/handlers-deliveries.ts"
import { reportCurrentDelivery } from "./delivery-ops.ts"

export async function countGateRaiseAsReport(ctx: DaemonHandlerContext, gate: Gate): Promise<Delivery | null> {
  return await reportCurrentDelivery(deliveryDepsOf(ctx), gate.taskId, gate.tabId, {
    outcome: "blocked",
    summary: gate.question,
    next: `awaiting owner decision ${gate.id}`,
  })
}

export interface GateAnswerDelivery {
  readonly deliveryId: string
  readonly footer: string
}

export async function armGateAnswerDelivery(
  ctx: DaemonHandlerContext,
  task: DaemonTask,
  gate: Gate,
): Promise<GateAnswerDelivery | null> {
  if (task.requireReport !== true) return null
  const delivery = await ctx.deliveries.arm({
    taskId: task.id,
    tabId: gate.tabId,
    source: "gate-answer",
    gateId: gate.id,
    promptHead: gate.question,
  })
  return { deliveryId: delivery.id, footer: deliveryFooter(delivery.id, ctx.runtime.roveApiInvocation()) }
}
