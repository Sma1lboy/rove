import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { rowReopening } from "@sma1lboy/rove-daemon/daemon/stores/tabs-ops.ts"
import type { PersistedSplit } from "./split-core"

interface TabBase {
  readonly id: string
  readonly title: string | null
  readonly ordinal: number
  readonly autoTitle?: string | null
  readonly lastTitle?: string | null
  readonly liveVendor?: VendorId | null
  readonly splitTree?: PersistedSplit | null
}

export interface Rewind {
  readonly id: string
  readonly at: number
  readonly text: string
  readonly undone?: true
  readonly pending?: true
  readonly back: { readonly sessionId?: string | null; readonly files?: number }
}

export const leftSessions = (
  tab: { readonly rewinds?: readonly Rewind[]; readonly sessionId?: string | null } | undefined,
): readonly string[] =>
  (tab?.rewinds ?? []).flatMap(({ back: { sessionId }, pending }) =>
    sessionId && !pending && sessionId !== tab?.sessionId ? [sessionId] : [],
  )

export interface RewindRow {
  readonly id: string
  readonly at: number
  readonly text: string
  readonly undone?: true
}

export function flippableRewinds(rewinds: readonly Rewind[] = []): readonly Rewind[] {
  const open = [...rewinds].reverse().find((r) => !r.undone)
  return rewinds.filter((r, i) => r === open || i === rewinds.length - 1)
}

export interface EngineTab extends TabBase {
  readonly kind: "engine"
  readonly vendor?: VendorId
  readonly engineCommand?: string
  readonly model?: string
  readonly modelEffort?: string
  readonly sessionId?: string | null
  readonly spawned?: boolean
  readonly forkFrom?: string | null
  readonly initialPrompt?: string | null
  readonly rewinds?: readonly Rewind[]
  readonly reopening?: number
  readonly updating?: boolean
  readonly ptyTask?: { readonly id: string; readonly worktree: string; readonly tabId?: string }
}

export const isReopening = (tab: TerminalTab): boolean => tab.kind === "engine" && rowReopening(tab)

export interface CommandTab extends TabBase {
  readonly kind: "command"
  readonly command: readonly string[]
  readonly purpose?: "editor"
}

export interface ContentTab extends TabBase {
  readonly kind: "content"
  readonly relPath: string
  readonly base?: string
}

export type TerminalTab = EngineTab | CommandTab | ContentTab

export interface TabsState {
  readonly tabs: readonly TerminalTab[]
  readonly activeId: string
  readonly nextOrdinal: number
  readonly reopenAs?: { readonly kind: "engine"; readonly vendor?: VendorId } | { readonly kind: "command" }
}
