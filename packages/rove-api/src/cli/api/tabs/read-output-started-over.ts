import { realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import type { EngineHistoryReader } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tab-shapes.ts"
import { runsBot } from "@sma1lboy/rove-daemon/daemon/contracts/bot-rows.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { canonicalEngineTab } from "@sma1lboy/rove-daemon/daemon/stores/engine-tabs.ts"

export const readsStartedOver = (
  task: Pick<SerializedTask, "connector">,
  cursor: string | undefined,
  source: string | undefined,
): boolean => runsBot(task.connector) && !cursor && !source

export interface SessionTimes {
  readonly born: number
  readonly last: number
}

export async function hadEarlierConversation(
  task: Pick<SerializedTask, "worktreePath">,
  tabId: string | undefined,
  tabs: readonly TerminalTab[],
  history: EngineHistoryReader | null,
  envelope: { readonly history?: { readonly sessionId?: string } },
  times: (id: string, worktree: string) => Promise<SessionTimes | null> = sessionTimes(history),
): Promise<boolean> {
  if (!history || !task.worktreePath) return false
  const worktree = task.worktreePath
  const tab = canonicalEngineTab(tabs)
  if (tabId && tabId !== tab?.id) return false
  const current = envelope.history?.sessionId ?? (tab?.kind === "engine" ? tab.sessionId : undefined)
  const ids = await history.listSessionIdsForWorktree(worktree).catch(() => [])
  const oldest = ids.find((id) => id !== current)
  if (oldest === undefined) return false
  if (!current) return true
  const [now, then] = await Promise.all([times(current, worktree), times(oldest, worktree)])
  return then !== null && (now === null || then.last <= now.born)
}

const sessionTimes =
  (history: EngineHistoryReader | null) =>
  async (id: string, worktree: string): Promise<SessionTimes | null> => {
    const at = async (file: string | null | undefined) => (file ? await stat(file).catch(() => null) : null)
    const st =
      (await at(history?.transcriptFile?.(id, await realpath(worktree).catch(() => worktree), homedir()))) ??
      (await at(await history?.transcriptPath(id, worktree).catch(() => null)))
    return st ? { born: st.birthtimeMs || st.mtimeMs, last: st.mtimeMs } : null
  }
