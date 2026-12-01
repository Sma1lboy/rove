import { useEffect } from "react"
import { chordCandidates } from "./chord.ts"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { dialog, page, toast } from "./ui.ts"
import { type PluginChord, pluginChordsLive, pluginHit, userKeys } from "./user-keys.ts"
import { typingInField } from "./workspace-keys.tsx"

async function fire(model: AppModel, binding: PluginChord): Promise<void> {
  try {
    if (binding.kind === "action") {
      await model.client.request("plugin.chordAction", { chord: binding.chord })
      return
    }
    const { taskId, tabId } = model.selection.get()
    if (!taskId) {
      toast(t("keys.pluginNoTask"), "error")
      return
    }
    const opened = await model.client.request<{ tabId: string }>("plugin.paneOpen", {
      taskId,
      pane: binding.target,
      ...(tabId ? { tabId } : {}),
    })
    await model.refreshTabsNow(taskId)
    model.select(taskId, opened.tabId)
  } catch (err) {
    toast(errorText(err), "error")
  }
}

export function usePluginChords(model: AppModel): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const bound = userKeys.get().plugins
      if (bound.length === 0 || !pluginChordsLive({ dialog: dialog.get() !== null, page: page.get() })) return
      if (typingInField(e.target)) return
      const hit = pluginHit(bound, chordCandidates(e))
      if (!hit) return
      e.preventDefault()
      e.stopImmediatePropagation()
      void fire(model, hit)
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [model])
}
