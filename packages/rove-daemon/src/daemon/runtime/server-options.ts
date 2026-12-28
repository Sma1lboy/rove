import type { UpdateInfo } from "../contracts/contracts.ts"
import type { DaemonClientConnection } from "./client-connection.ts"
import type { DaemonEventBus } from "./event-bus.ts"
import type { DaemonRuntimeAdapter } from "./runtime.ts"

export interface DaemonServerOptions {
  readonly runtime: DaemonRuntimeAdapter
  readonly socketPath?: string
  readonly pidPath?: string
  readonly homeDir?: string
  readonly startedAt?: Date
  readonly onStop?: () => void | Promise<void>
  readonly checkUpdate?: () => Promise<UpdateInfo | null>
  readonly updatePollMs?: number
  readonly autoTitlePollMs?: number
  readonly prStatusPollMs?: number
  readonly uiPrefsDebounceMs?: number
  readonly keybindingsDebounceMs?: number
  readonly worktreeChangesTickMs?: number
  readonly transcriptActivityTickMs?: number
  readonly lowDiskTickMs?: number
  readonly isViewed?: (taskId: string) => boolean
  readonly inUse?: (taskId: string, tabId: string) => boolean
  readonly mods?: { readonly binPath: string }
  readonly socketWatchMs?: number
  readonly keepAlive?: () => boolean
  readonly resident?: boolean
}

export interface DaemonServer {
  readonly socketPath: string
  readonly pidPath: string
  readonly startedAt: Date
  readonly clients: ReadonlySet<DaemonClientConnection>
  readonly closed: Promise<void>
  reevaluateIdle(): void
  publish: DaemonEventBus["publish"]
  close(): Promise<void>
}
