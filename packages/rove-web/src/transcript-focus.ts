import { showPanel } from "./panel-state.ts"
import { createStore } from "./store.ts"
import type { HitRef } from "./transcript-data.ts"

export interface TranscriptTarget {
  readonly taskId: string
  readonly hit: HitRef
  readonly nonce: number
}

export const transcriptTarget = createStore<TranscriptTarget | null>(null)

let nonce = 0

export function openTranscriptAt(taskId: string, hit: HitRef): void {
  transcriptTarget.set({ taskId, hit, nonce: ++nonce })
  showPanel(taskId, "chat")
}
