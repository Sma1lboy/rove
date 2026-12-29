import { openOnChat } from "../blocks/block-legacy.ts"
import { showSessionTab } from "../blocks/block-state.ts"
import { showPanel } from "../panels/panel-state.ts"
import { isNarrow } from "../shell/layout.ts"
import { createStore } from "../store.ts"
import type { Entry } from "./transcript-data.ts"

export interface TranscriptTarget {
  readonly taskId: string
  readonly hit: HitRef
  readonly nonce: number
}

export const transcriptTarget = createStore<TranscriptTarget | null>(null)

export const earlierChat = createStore<{ readonly taskId: string; readonly sessionId: string } | null>(null)

export function leaveEarlierChat(taskId?: string): void {
  if (!taskId || earlierChat.get()?.taskId === taskId) earlierChat.set(null)
}

let nonce = 0

export function openTranscriptAt(taskId: string, hit: HitRef & { readonly sessionId?: string }): void {
  earlierChat.set(hit.sessionId ? { taskId, sessionId: hit.sessionId } : null)
  transcriptTarget.set({ taskId, hit, nonce: ++nonce })
  showChat(taskId)
}

export function showChat(taskId: string): void {
  if (isNarrow()) {
    showPanel(taskId, "chat")
    return
  }
  openOnChat(taskId)
  showSessionTab(taskId, { chat: true })
}

export interface HitRef {
  readonly at: string
  readonly role: string
  readonly snippet: string
}

const plain = (text: string): string =>
  text
    .replace(/[*_`]+/g, "")
    .replace(/[…\s]+/g, " ")
    .trim()
    .toLowerCase()

export function locateHit(entries: readonly Entry[], hit: HitRef): number | null {
  const exact = entries.find((entry) => entry.at === hit.at && entry.role === hit.role)
  if (exact) return exact.index
  const said = hit.snippet.split("…").map(plain).filter(Boolean)
  if (said.length === 0) return null
  const holds = (text: string) => said.every((piece) => text.includes(piece))
  return entries.find((entry) => entry.role === hit.role && holds(plain(entry.text)))?.index ?? null
}

export type HitStep = { readonly show: number } | "older" | "refresh" | "missing"

export function hitStep(
  hit: HitRef,
  shown: { readonly entries: readonly Entry[]; readonly older: boolean; readonly fresh: boolean },
): HitStep {
  const index = locateHit(shown.entries, hit)
  if (index !== null) return { show: index }
  if (shown.older && hitIsOlder(shown.entries, hit)) return "older"
  return shown.fresh ? "missing" : "refresh"
}

export function hitIsOlder(entries: readonly Entry[], hit: HitRef): boolean {
  const first = entries[0]
  if (!first) return true
  const [a, b] = [Date.parse(first.at), Date.parse(hit.at)]
  return Number.isNaN(a) || Number.isNaN(b) ? true : a > b
}
