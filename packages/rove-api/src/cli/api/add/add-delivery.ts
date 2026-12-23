import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { roveApiInvocation } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import type { TaskStatus } from "@sma1lboy/rove-core/types/task.ts"
import { deliveryFooter } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { mayHaveLanded } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { modPrompt } from "../runtime/mod-prompt.ts"
import { type DeliveredPrompt, type PromptTarget, type VerbContext, promptMayHaveLanded } from "../verbs/types.ts"

export async function applyPostCreateFlags(
  daemon: DaemonRpc,
  taskId: string,
  args: VerbContext["args"],
): Promise<boolean> {
  const status = args.enumOf<TaskStatus>("status")
  if (status) await daemon.request("task.status", { taskId, status })
  const pin = args.bool("pin")
  if (pin !== undefined) await daemon.request("task.pin", { taskId, pinned: pin })
  const requireReport = args.bool("require-report")
  if (requireReport !== undefined) await daemon.request("task.requireReport", { taskId, required: requireReport })
  return Boolean(status) || pin !== undefined || requireReport !== undefined
}

export async function deliverArmed(
  ctx: VerbContext,
  daemon: DaemonRpc,
  taskId: string,
  target: PromptTarget,
  prompt: string,
): Promise<DeliveredPrompt & { deliveryId?: string }> {
  const text = modPrompt(prompt)
  if (ctx.args.bool("require-report") !== true && ctx.args.bool("expect-report") !== true) {
    return ctx.runtime.deliverPrompt(daemon, target, text)
  }
  const { deliveryId } = await daemon.request<{ deliveryId: string }>("delivery.arm", {
    taskId,
    tabId: "tab-1",
    promptHead: prompt,
  })
  const settle = (delivered: boolean) =>
    daemon.request("delivery.settle", { deliveryId, delivered, tabId: "tab-1" }).catch(() => {})
  try {
    const delivered = await ctx.runtime.deliverPrompt(
      daemon,
      target,
      `${text}\n\n${deliveryFooter(deliveryId, roveApiInvocation())}`,
    )
    await settle(promptMayHaveLanded(delivered))
    return { ...delivered, deliveryId }
  } catch (err) {
    await settle(mayHaveLanded(err))
    throw err
  }
}

export async function persistPrompt(daemon: DaemonRpc, taskId: string, prompt: string): Promise<boolean> {
  try {
    await daemon.request("task.setPrompt", { taskId, prompt })
    return true
  } catch (err) {
    console.error(`[rove api add] task.setPrompt failed for ${taskId} — no "Run again" for this task:`, err)
    return false
  }
}
