import type { AttentionRow } from "rove-bridge/protocol"
import type { AppModel } from "../model.ts"
import { closeDialogWithoutRestore, page, routineFocus, toast } from "../ui.ts"

export async function updateEpisode(
  model: AppModel,
  row: AttentionRow,
  action: "read" | "later" | "restore" | "handle" = "read",
): Promise<void> {
  if (action === "read" && !row.unread) return
  if ((row.gateId || row.state === "decision_needed") && action !== "read") return
  await model.client
    .request("attention.update", { key: row.episodeKey, gateId: row.gateId, taskId: row.taskId, at: row.at, action })
    .catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
}

export function openRoutineEpisode(model: AppModel, row: AttentionRow): void {
  void updateEpisode(model, row)
  closeDialogWithoutRestore()
  routineFocus.set(row.automationId ?? null)
  page.set("routines")
}
