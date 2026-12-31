import { narrowTo } from "../panels/panel-layout.ts"
import { isNarrow } from "../shell/layout.ts"
import { openOnTerminal } from "./block-legacy.ts"
import { leafWith, mainLeaf, place } from "./block-model.ts"
import { editBlocks } from "./block-state.ts"

export function showEngineTerminal(taskId: string, tabId: string): void {
  if (isNarrow()) {
    narrowTo(taskId, "terminal")
    return
  }
  openOnTerminal(taskId)
  editBlocks(taskId, (now) =>
    place(now, `term:${tabId}`, { leaf: (leafWith(now, `chat:${tabId}`) ?? mainLeaf(now)).id }),
  )
}
