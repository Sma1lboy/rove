import { findEngineKey, listSessionsOrNull, openPtyHost } from "@sma1lboy/rove-api/cli/api/tabs/pty-delivery.ts"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineInputTyped } from "@sma1lboy/rove-core/engine/screen/screen-input.ts"
import { hostedScreenRows } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import { type TaskTabRow, taskEngineArgv } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { aliasKey, ptyScopeFor } from "@sma1lboy/rove-daemon/daemon/pty/pty-alias.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"

export function engineKeyFor(
  tasks: readonly SerializedTask[],
  sessions: readonly PtySessionInfo[],
  id: string,
  tabId?: string,
): string | null {
  const scope = ptyScopeFor(tasks, id)
  if (tabId) {
    const alias = scope.alias?.tabId === tabId ? aliasKey(scope.alias) : null
    return sessions.find((s) => s.alive && (s.key === `${id}::${tabId}` || s.key === alias))?.key ?? null
  }
  const task = tasks.find((row) => row.id === id)
  return findEngineKey(sessions, id, task && taskEngineArgv(task)[0], scope)
}

export async function engineInputHasText(
  tasks: readonly SerializedTask[],
  tabs: readonly TaskTabRow[],
  id: string,
  tabId?: string,
): Promise<boolean> {
  const host = await openPtyHost()
  if (!host) return false
  try {
    const key = engineKeyFor(tasks, (await listSessionsOrNull(host.rpc)) ?? [], id, tabId)
    if (!key) return false
    const tab = tabs.find((row) => key.endsWith(`::${row.id}`)) ?? tabs.find((row) => row.kind === "engine")
    const vendor = tab?.liveVendor ?? tab?.vendor ?? tasks.find((row) => row.id === id)?.vendor
    const rows = vendor ? await hostedScreenRows(host.rpc, key) : null
    return rows !== null && engineInputTyped(sessionProtocol(vendor as VendorId), rows)
  } finally {
    host.close()
  }
}
