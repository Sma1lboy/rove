import { createElement, useEffect, useRef } from "react"
import type { AppModel } from "./model.ts"
import { usePrefs } from "./prefs.ts"
import { TermEngineModal } from "./term-engine-modal.tsx"
import { type TermEngine, useTermEngine } from "./term-engine.ts"
import { dialog } from "./ui.ts"

export function shouldOpenTermEngineModal(
  owed: boolean,
  taskCount: number | undefined,
  engine: TermEngine,
  dialogOpen: boolean,
): boolean {
  return owed && taskCount !== undefined && taskCount > 0 && engine === "ghostty" && !dialogOpen
}

export function useTermEngineNotice(model: AppModel, taskCount: number | undefined): void {
  const owed = usePrefs().prefs.termEngineNoticeSeen === false
  const engine = useTermEngine()
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    if (!shouldOpenTermEngineModal(owed, taskCount, engine, dialog.get() !== null)) return
    opened.current = true
    dialog.set(createElement(TermEngineModal, { model }))
  }, [model, owed, taskCount, engine])
}
