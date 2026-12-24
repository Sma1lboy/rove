import type { DocNotice } from "@sma1lboy/rove-daemon/daemon/contracts/doc-contracts.ts"
import { getEngineProtocol } from "../core/engine-presets.ts"
import { createEngineHookAdapter } from "./hook-adapter.ts"

export type AskDaemon = (name: "doc.notice", payload: Record<string, unknown>) => Promise<unknown>

export interface NoteTarget {
  readonly taskId: string
  readonly tabId: string
  readonly engine: string | undefined
  readonly headless?: boolean
}

export type TakenNote = DocNotice & Pick<NoteTarget, "taskId" | "tabId">

export function hearsFromItsHook({ engine, headless }: Pick<NoteTarget, "engine" | "headless">): boolean {
  const protocol = engine && getEngineProtocol(engine)
  return !headless && !!protocol && createEngineHookAdapter(protocol).turnContext !== undefined
}

export async function takeDocNote(ask: AskDaemon, target: NoteTarget, prompt: string): Promise<TakenNote | null> {
  if (hearsFromItsHook(target) || prompt.trimStart().startsWith("/")) return null
  const { taskId, tabId } = target
  const notice = (await ask("doc.notice", { taskId, tabId }).catch(() => null)) as DocNotice | null
  return notice?.text ? { ...notice, taskId, tabId } : null
}

export async function giveBackDocNote(ask: AskDaemon, note: TakenNote | null): Promise<void> {
  if (!note) return
  const { taskId, tabId, taken } = note
  await ask("doc.notice", { taskId, tabId, giveBack: taken }).catch(() => {})
}
