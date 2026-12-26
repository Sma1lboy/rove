import { createElement, useEffect, useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { chatsAsBot } from "../bots/bots.ts"
import { usedBefore } from "../desktop/seen-version.ts"
import type { AppModel } from "../model.ts"
import { usePrefs } from "../settings/prefs.ts"
import { dialog } from "../ui.ts"
import { TermEngineModal } from "./term-engine-modal.tsx"
import { type TermEngine, useTermEngine } from "./term-engine.ts"

const GHOSTTY_SINCE = "0.9.322"

export const terminalSessionCount = (tasks: readonly Pick<TaskRow, "connector">[] | undefined): number | undefined =>
  tasks?.filter((task) => !chatsAsBot(task)).length

export function shouldOpenTermEngineModal(
  owed: boolean,
  taskCount: number | undefined,
  engine: TermEngine,
  dialogOpen: boolean,
  sawOldTerminal: boolean,
): boolean {
  return owed && sawOldTerminal && taskCount !== undefined && taskCount > 0 && engine === "ghostty" && !dialogOpen
}

export function useTermEngineNotice(model: AppModel, taskCount: number | undefined): void {
  const owed = usePrefs().prefs.termEngineNoticeSeen === false
  const engine = useTermEngine()
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    if (!shouldOpenTermEngineModal(owed, taskCount, engine, dialog.get() !== null, usedBefore(GHOSTTY_SINCE))) return
    opened.current = true
    dialog.set(createElement(TermEngineModal, { model }))
  }, [model, owed, taskCount, engine])
}
