import type { TerminalTab } from "@sma1lboy/rove-core/tabs/terminal-tabs-core.ts"
import { useState } from "react"
import type { UsageLimit } from "../panes/terminal/engine-exit-banner"
import { useTabRowStatus } from "./row-status-sync"
import type { NewChatPreset } from "./use-tab-dialogs"

export function useUsageLimit(io: {
  readonly taskId: string
  readonly tab: TerminalTab
  readonly suppressed: boolean
  readonly requestNewChat: (preset?: NewChatPreset) => void
}): UsageLimit | undefined {
  const status = useTabRowStatus(io.taskId, io.tab.id)
  const [dismissed, setDismissed] = useState<{ readonly tabId: string; readonly since: number } | null>(null)
  if (io.tab.kind !== "engine" || io.suppressed || status?.reason !== "rate_limited") return undefined
  if (dismissed?.tabId === io.tab.id && dismissed.since === status.since) return undefined
  return {
    onContinueInEngine: () => io.requestNewChat({ context: "continue" }),
    onDismiss: () => setDismissed({ tabId: io.tab.id, since: status.since }),
  }
}
