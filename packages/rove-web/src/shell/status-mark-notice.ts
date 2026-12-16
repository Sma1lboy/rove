import { useEffect } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { setPref, usePrefs } from "../settings/prefs.ts"
import { toast } from "../ui.ts"
import { setStatusMarkStyle, useStatusMarkStyle } from "./status-mark.ts"

const NOTICE_MS = 20_000

export function useStatusMarkNotice(model: AppModel, taskCount: number | undefined): void {
  const owed = usePrefs().prefs.statusMarkNoticeSeen === false
  const style = useStatusMarkStyle()
  useEffect(() => {
    if (!owed || taskCount === undefined) return
    void setPref(model.client, "statusMarkNoticeSeen", true)
    if (taskCount === 0 || style === "dots") return
    toast(
      t("rail.markNotice"),
      "info",
      { label: t("rail.markNoticeUndo"), run: () => setStatusMarkStyle(model.client, "dots") },
      NOTICE_MS,
    )
  }, [model, owed, taskCount, style])
}
