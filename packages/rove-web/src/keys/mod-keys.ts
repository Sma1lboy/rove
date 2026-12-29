import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { useEffect } from "react"
import { t } from "../i18n/index.ts"
import { once } from "../lib/press/once.ts"
import type { AppModel } from "../model.ts"
import { dialog, page, toast } from "../ui.ts"
import { chordCandidates } from "./chord.ts"
import { type ModChord, modChordsLive, modHit, userKeys } from "./user-keys.ts"
import { typingInField } from "./workspace-keys.tsx"

async function fire(model: AppModel, binding: ModChord): Promise<void> {
  await once(
    `chord:${binding.chord}`,
    "",
    async () => {
      try {
        if (binding.kind === "action") {
          await model.client.request("plugin.chordAction", { chord: binding.chord })
          return
        }
        const { taskId, tabId } = model.selection.get()
        if (!taskId) {
          toast(t("keys.modNoTask"), "error")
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
    },
    { silent: true },
  )
}

export function useModChords(model: AppModel): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const bound = userKeys.get().mods
      if (bound.length === 0 || !modChordsLive({ dialog: dialog.get() !== null, page: page.get() })) return
      if (typingInField(e.target)) return
      const hit = modHit(bound, chordCandidates(e))
      if (!hit) return
      e.preventDefault()
      e.stopImmediatePropagation()
      void fire(model, hit)
    }
    window.addEventListener("keydown", onKey, { capture: true })
    return () => window.removeEventListener("keydown", onKey, { capture: true })
  }, [model])
}
