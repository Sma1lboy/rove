import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import type { Terminal } from "@xterm/xterm"

export const SCROLL_PAGE_LINES = 10

export type Notice =
  | { readonly kind: "none" }
  | { readonly kind: "restored" }
  | { readonly kind: "notLive" }
  | { readonly kind: "exited"; readonly code: number | null }
  | { readonly kind: "failed"; readonly message: string; readonly away?: boolean }

export interface TermHandle {
  readonly term: Terminal
  readonly screen?: { read(): Promise<ScreenRow[]>; onWrite(cb: () => void): { dispose(): void } }
  readonly stream: string
  scrollLines(lines: number): void
  scrollToTop(): void
  scrollToBottom(): void
  armCtrl(onUsed: (() => void) | null): void
  reattach(): Promise<void>
  setEngine(protocol: string | undefined): void
  snapshot(): string
  rest(): void
  wake(): void
  dispose(): void
}

export function engineTabId(tabs: readonly { id: string; kind: string }[] | undefined, picked: string | null) {
  return (tabs?.find((tab) => tab.id === picked && tab.kind === "engine") ?? tabs?.find((tab) => tab.kind === "engine"))
    ?.id
}

export function streamKey(taskId: string, tabId: string, leafId?: string): string {
  return leafId && leafId !== "leaf-1" ? `${taskId}::${tabId}::${leafId}` : `${taskId}::${tabId}`
}
