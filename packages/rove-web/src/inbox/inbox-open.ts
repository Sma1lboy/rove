import type { AttentionRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"
import { beforeLayer, layerDepth } from "../shell/back/layers.ts"
import { closeDialogWithoutRestore, page, routineFocus, toast } from "../ui.ts"

export async function updateEpisode(
  model: AppModel,
  row: AttentionRow,
  action: "read" | "later" | "restore" | "handle" = "read",
): Promise<void> {
  if (action === "read" && !row.unread) return
  if ((row.gateId || row.state === "decision_needed") && action !== "read") return
  await sendEpisode(model, row, action).catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
}

export function sendEpisode(model: AppModel, row: AttentionRow, action: string, once?: string): Promise<unknown> {
  const { episodeKey: key, gateId, taskId, at } = row
  return model.client.request("attention.update", { key, gateId, taskId, at, action, ...(once ? { once } : {}) })
}

export function openRoutineEpisode(model: AppModel, row: AttentionRow): void {
  void updateEpisode(model, row)
  const depth = layerDepth()
  if (depth === 0 || (depth === 1 && (page.get() === "inbox" || page.get() === "more"))) beforeLayer()
  closeDialogWithoutRestore()
  routineFocus.set(row.automationId ?? null)
  page.set("routines")
}
