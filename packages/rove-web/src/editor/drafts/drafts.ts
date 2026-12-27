import type { DiskText } from "rove-bridge/protocol"
import type { Store } from "../../store.ts"
import type { Draft } from "./draft-slots.ts"
import type { LastWords } from "./last-words.ts"

export type LoadNote = "older" | "unread" | "unchecked" | "missed"

export interface Drafts {
  look(): Promise<boolean>
  load(key: string): Promise<LoadNote | undefined> | undefined
  take(key: string, disk?: DiskText | null): Draft | undefined
  missed(key: string): readonly LastWords[]
  forgetMissed(key: string): void
  has(key: string): boolean
  mayRestore(key: string): Promise<"yes" | "touched" | "unmarked">
  set(key: string, draft: Draft, disk?: string): void
  delete(key: string): void
  move(from: string, to: string): void
  leave(key: string): void
  flush(atOnce?: boolean, tryHere?: boolean): void
  leaving(on: boolean): void
  fitsHere(): boolean
  atRisk(): boolean
  readonly unstored: Store<ReadonlySet<string>>
}
