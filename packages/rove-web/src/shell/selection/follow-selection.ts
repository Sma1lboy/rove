import { newConversation } from "../../bots/conversations/conversations.ts"
import type { AppModel } from "../../model.ts"
import { followNarrowView, openNarrowView } from "../../panels/panel-layout.ts"
import { opensInChat } from "../../panels/phone-chat-first.ts"
import { packageView } from "../../theme-package/package-view.ts"
import { themePackageStore } from "../../theme-package/runtime.ts"
import { launchFocus, newSession, page, settingsAt } from "../../ui.ts"

export function followSelection(model: AppModel): () => void {
  let last = model.selection.get()
  openNarrowView(last.taskId, last.tabId, opensInChat(model, last.taskId, last.tabId))
  return model.selection.subscribe(() => {
    const next = model.selection.get()
    if (next.taskId !== last.taskId || !model.fillingTab) {
      const pickedByPerson = next.taskId !== null
      if (pickedByPerson) {
        settingsAt.set(null)
        page.set(null)
      }
      newSession.set(null)
      launchFocus.set(null)
      newConversation.set(null)
    }
    if (next.taskId !== last.taskId && themePackageStore.get().activePack?.manifest.slots?.["package.view"])
      packageView.set(null)
    followNarrowView(last, next, opensInChat(model, next.taskId, next.tabId))
    last = next
  })
}
