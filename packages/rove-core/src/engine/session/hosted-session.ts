import { ensurePtyHostReachable } from "@sma1lboy/rove-daemon/client/pty-process.ts"
import type { PtyOpenResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { type PtyScope, aliasKey, unclaimedSessions } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import type { TerminalDefaultColors } from "@sma1lboy/rove-daemon/daemon/tasks/terminal-colors.ts"
import { readPersistedTerminalDefaultColors } from "../../theme/terminal-colors.ts"
import {
  type HostedSessionClient,
  type HostedSessionRpc,
  commandHasEngineWord,
  connectHostedSessionClient,
  isHostedTaskKey,
  sessionArgvNamesEngine,
} from "./hosted-session-host.ts"
import type { EngineSessionLaunch } from "./session-launch.ts"

export async function ensureHostedSessionHost(): Promise<HostedSessionClient> {
  return connectHostedSessionClient(await ensurePtyHostReachable())
}

function tabOrder(key: string): number {
  const n = Number(/tab-(\d+)$/.exec(key)?.[1])
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY
}

export function findHostedEngineKey(
  sessions: readonly PtySessionInfo[],
  taskId: string,
  engineBin?: string,
  scope?: PtyScope,
): string | null {
  if (scope?.alias) {
    const key = aliasKey(scope.alias)
    if (sessions.some((s) => s.alive && s.key === key)) return key
  }
  const mine = unclaimedSessions(sessions, scope)
    .filter((s) => s.alive && isHostedTaskKey(s.key, taskId))
    .sort((a, b) => tabOrder(a.key) - tabOrder(b.key))
  const tab1 = mine.find((s) => s.key === `${taskId}::tab-1`)
  if (tab1) return tab1.key
  if (engineBin) {
    const byCommand = mine.find((s) => commandHasEngineWord(s.command, engineBin))
    if (byCommand) return byCommand.key
  }
  return mine.find((s) => sessionArgvNamesEngine(s.command))?.key ?? null
}

export async function ensureHostedEngine(
  rpc: HostedSessionRpc,
  cwd: string,
  launch: EngineSessionLaunch,
  defaultColors: TerminalDefaultColors = readPersistedTerminalDefaultColors(),
): Promise<PtyOpenResult> {
  const result = await rpc.request<PtyOpenResult>("pty.open", {
    key: launch.key,
    cwd,
    command: launch.command,
    defaultColors,
    ...(launch.envPolicy ? { envPolicy: launch.envPolicy } : {}),
  })
  await rpc.request("pty.detach", { key: launch.key }).catch(() => {})
  return result
}

export {
  type HostedPromptDeliveryOpts,
  type PromptWriteOutcome,
  awaitPasteReady,
  deliverToHostedKey,
  writeHostedPrompt,
  writeHostedPromptIfLive,
} from "./hosted-prompt-delivery.ts"
export {
  type HostedSessionClient,
  type HostedSessionRpc,
  type KillHostedSessionsOpts,
  hostedTaskKeys,
  isHostedTaskKey,
  killHostedSessions,
  listHostedSessions,
  listHostedSessionsOrNull,
  openHostedSessionHost,
  sessionArgvNamesEngine,
  writeHosted,
} from "./hosted-session-host.ts"
export {
  awaitEngineProcess,
  hostedStartFailure,
  type PasteFirstMessageOptions,
  pastePromptWhenEngineUp,
} from "./hosted-session-readiness.ts"
