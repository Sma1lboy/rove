import { useEffect } from "react"
import { usedBefore } from "../desktop/seen-version.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { setPref, usePrefs } from "../settings/prefs.ts"
import { toast } from "../ui.ts"
import { type StatusMarkStyle, setStatusMarkStyle, useStatusMarkStyle } from "./status-mark.ts"

const NOTICE_MS = 20_000
const ENGINE_MARKS_SINCE = "0.9.285"

export function markNoticeStep(
  owed: boolean,
  taskCount: number | undefined,
  style: StatusMarkStyle,
  sawOldMarks: boolean,
): "wait" | "settle" | "tell" {
  if (!owed || !sawOldMarks || taskCount === undefined) return "wait"
  return taskCount === 0 || style === "dots" ? "settle" : "tell"
}

export function useStatusMarkNotice(model: AppModel, taskCount: number | undefined): void {
  const owed = usePrefs().prefs.statusMarkNoticeSeen === false
  const style = useStatusMarkStyle()
  useEffect(() => {
    const step = markNoticeStep(owed, taskCount, style, usedBefore(ENGINE_MARKS_SINCE))
    if (step === "wait") return
    void setPref(model.client, "statusMarkNoticeSeen", true)
    if (step === "settle") return
    toast(
      t("rail.markNotice"),
      "info",
      { label: t("rail.markNoticeUndo"), run: () => setStatusMarkStyle(model.client, "dots") },
      NOTICE_MS,
    )
  }, [model, owed, taskCount, style])
}
