import { type RefObject, useLayoutEffect, useRef } from "react"
import type { useRow } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { type TermHandle, streamKey } from "../term-contract.ts"

export interface HeldMessage {
  readonly id: string
  readonly text: string
  readonly at?: number
  readonly waits?: string
  readonly ask?: string
  readonly followUp?: string
}

export function usePendingCaret(field: RefObject<HTMLTextAreaElement | null>) {
  const pending = useRef<{ readonly at: number; readonly focus: boolean } | null>(null)
  useLayoutEffect(() => {
    const to = pending.current
    if (!to || !field.current) return
    pending.current = null
    if (to.focus) field.current.focus({ preventScroll: true })
    field.current.setSelectionRange(to.at, to.at)
  })
  return pending
}

export function engineInTerminal(
  model: AppModel,
  task: NonNullable<ReturnType<typeof useRow>>,
  tabId: string,
  terminal: TermHandle | null | undefined,
): string | null | undefined {
  const tab = model.tabs.get()[task.id]?.find((row) => row.id === tabId)
  const direct =
    terminal &&
    tab?.kind === "engine" &&
    tab.engineAlive &&
    !tab.viewOf &&
    terminal.stream === streamKey(task.id, tabId) &&
    terminal.term.modes.bracketedPasteMode &&
    task.tabStatus?.[tabId]?.kind !== "needs-input" &&
    !model.tasks.get()?.gates?.some((gate) => gate.taskId === task.id && gate.status === "open")
  return direct ? (tab.engineProtocol ?? task.engine?.protocol ?? task.engine?.id) : undefined
}
