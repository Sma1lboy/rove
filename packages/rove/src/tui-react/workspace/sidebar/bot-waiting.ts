import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { botNeedsCount, familyRow } from "@sma1lboy/rove-core/bots/home/family.ts"
import { BOT_CONNECTOR } from "@sma1lboy/rove-core/bots/store.ts"
import { createStateCell } from "@sma1lboy/rove-core/lib/node/external-store.ts"
import { useEffect, useSyncExternalStore } from "react"
import { rowStatusCell, taskRowStatus } from "./row-status-sync"

export const waitingBotsCell = createStateCell<string>("", "bots.waiting")

export function waitingBots(
  tasks: readonly (Parameters<typeof familyRow>[0] & { readonly connector?: string })[],
  gates: Parameters<typeof botNeedsCount>[2],
): string[] {
  const bots = tasks.filter((task) => task.connector === BOT_CONNECTOR)
  if (bots.length === 0) return []
  const rows = tasks.map((task) => familyRow(task, taskRowStatus(rowStatusCell.get(), task.id)))
  return bots.map((bot) => bot.id).filter((id) => botNeedsCount({ id }, rows, gates) > 0)
}

export function useWaitingBotsSync(orchestrator: Pick<RemoteOrchestrator, "tasksSignal" | "gatesSignal">): void {
  useEffect(() => {
    const tasks = orchestrator.tasksSignal()
    const gates = orchestrator.gatesSignal()
    const take = (): void => waitingBotsCell.set(waitingBots(tasks(), gates()).join("|"))
    take()
    const offs = [tasks.subscribe(take), gates.subscribe(take), rowStatusCell.subscribe(take)]
    return () => {
      for (const off of offs) off()
    }
  }, [orchestrator])
}

export function useBotWaiting(taskId: string): boolean {
  const pick = () => waitingBotsCell.get().split("|").includes(taskId)
  return useSyncExternalStore(waitingBotsCell.subscribe, pick, pick)
}
