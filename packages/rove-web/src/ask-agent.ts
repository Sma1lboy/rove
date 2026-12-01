import type { AppModel } from "./model.ts"
import { openTab } from "./task-dialogs.tsx"
import { closeDialog } from "./ui.ts"

export async function askAgent(model: AppModel, prompt: string): Promise<void> {
  const { taskId } = await model.client.request<{ taskId: string }>("task.openScratch")
  await openTab(model, taskId, { kind: "engine", prompt })
  closeDialog()
}
