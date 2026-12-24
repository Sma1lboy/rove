import { dotLook } from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"
import {
  type RowStatus,
  type RowStatusKind,
  type RowStatusReason,
  type TabStatus,
  taskStatus,
} from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { useMemo, useSyncExternalStore } from "react"
import { type RowStatusMap, rowStatusCell, taskRowStatus } from "../../workspace/sidebar/row-status-sync"

const asTab = (status: RowStatus): TabStatus => ({ ...status, alive: true, restored: false, tracked: true })

export function moreUrgent(own: RowStatus | undefined, hidden: RowStatus | undefined): RowStatus | undefined {
  return own && hidden ? taskStatus({ own: asTab(own), hidden: asTab(hidden) }) : (own ?? hidden)
}

const NO_SUBSCRIBE = (): (() => void) => () => {}

export function mostUrgentStatus(map: RowStatusMap, taskIds: readonly string[]): RowStatus | undefined {
  const children: Record<string, TabStatus> = {}
  for (const id of taskIds) {
    const status = taskRowStatus(map, id)
    if (status) children[id] = asTab(status)
  }
  return Object.keys(children).length === 0 ? undefined : taskStatus(children)
}

export function useMostUrgentStatus(taskIds: readonly string[], enabled: boolean): RowStatus | undefined {
  const read = (): string => {
    const status = enabled ? mostUrgentStatus(rowStatusCell.get(), taskIds) : undefined
    return status ? `${status.kind}|${status.reason ?? ""}|${status.autoResumes ? "1" : ""}` : ""
  }
  const key = useSyncExternalStore(enabled ? rowStatusCell.subscribe : NO_SUBSCRIBE, read, read)
  return useMemo((): RowStatus | undefined => {
    if (key === "") return undefined
    const [kind, reason, autoResumes] = key.split("|")
    return {
      kind: kind as RowStatusKind,
      since: 0,
      ...(reason ? { reason: reason as RowStatusReason } : {}),
      ...(autoResumes === "1" ? { autoResumes: true } : {}),
    }
  }, [key])
}

export function useNeedsYou(enabled: boolean): ReadonlySet<string> {
  const read = (): string =>
    enabled
      ? Object.entries(rowStatusCell.get())
          .filter(([, status]) => ["waiting", "error"].includes(dotLook(status.task)))
          .map(([id]) => id)
          .sort()
          .join("|")
      : ""
  const key = useSyncExternalStore(enabled ? rowStatusCell.subscribe : NO_SUBSCRIBE, read, read)
  return useMemo(() => new Set(key.split("|")), [key])
}
