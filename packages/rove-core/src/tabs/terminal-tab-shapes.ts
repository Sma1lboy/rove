import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { PersistedSplit } from "./terminal-tab-split"

interface TabBase {
  readonly id: string
  readonly title: string | null
  readonly ordinal: number
  readonly autoTitle?: string | null
  readonly lastTitle?: string | null
  readonly liveVendor?: VendorId | null
  readonly splitTree?: PersistedSplit | null
}

export interface EngineTab extends TabBase {
  readonly kind: "engine"
  readonly vendor?: VendorId
  readonly engineCommand?: string
  readonly sessionId?: string | null
  readonly spawned?: boolean
  readonly forkFrom?: string | null
  readonly initialPrompt?: string | null
  readonly ptyTask?: { readonly id: string; readonly worktree: string; readonly tabId?: string }
}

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
