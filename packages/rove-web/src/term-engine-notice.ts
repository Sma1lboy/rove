import { useEffect } from "react"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { setPref, usePrefs } from "./prefs.ts"
import { type TermEngine, useTermEngine } from "./term-engine.ts"
import { toast } from "./ui.ts"

const NOTICE_MS = 20_000

export function shouldToastTermEngineNotice(owed: boolean, taskCount: number | undefined, engine: TermEngine): boolean {
  return owed && taskCount !== undefined && taskCount > 0 && engine === "ghostty"
}

export function useTermEngineNotice(model: AppModel, taskCount: number | undefined): void {
  const owed = usePrefs().prefs.termEngineNoticeSeen === false
  const engine = useTermEngine()
  useEffect(() => {
    if (!owed || taskCount === undefined) return
    void setPref(model.client, "termEngineNoticeSeen", true)
    if (!shouldToastTermEngineNotice(owed, taskCount, engine)) return
    toast(
      t("rail.termEngineNotice"),
      "info",
      { label: t("rail.termEngineNoticeUndo"), run: () => void setPref(model.client, "termEngine", "xterm") },
      NOTICE_MS,
    )
  }, [model, owed, taskCount, engine])
}
