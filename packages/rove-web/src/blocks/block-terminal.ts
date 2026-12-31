import { narrowTo } from "../panels/panel-layout.ts"
import { isNarrow } from "../shell/layout.ts"
import { leafWith, place } from "./block-model.ts"
import { editBlocks } from "./block-state.ts"

export function showEngineTerminal(taskId: string, tabId: string): void {
  if (isNarrow()) narrowTo(taskId, "terminal")
  else
    editBlocks(taskId, (now) => {
      const chat = leafWith(now, `chat:${tabId}`)
      return chat ? place(now, `term:${tabId}`, { leaf: chat.id }) : now
    })
}
