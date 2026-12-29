import type { AppModel } from "../model.ts"
import { closeDialog } from "../ui.ts"
import { openTab } from "./task-dialogs.tsx"

export async function askAgent(model: AppModel, prompt: string): Promise<void> {
  /* act-ok: 3 ask dialog has busy */
  const { taskId } = await model.client.request<{ taskId: string }>("task.openScratch")
  await openTab(model, taskId, { kind: "engine", prompt })
  closeDialog()
}
