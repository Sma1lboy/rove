/** @jsxImportSource @opentui/react */

import type { TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { SidebarRow } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { type WorktreeChanges, pickPushedChanges } from "@sma1lboy/rove-client/worktree/worktree-changes.ts"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { sidebarPollClockSnapshot, subscribeSidebarPollClock } from "../../../tui/lib/sidebar-poll-clock"
import { spinnerFrameSnapshot, subscribeSpinnerFrame } from "../../../tui/lib/spinner-frame-store"
import { DONE_PULSE_MS } from "../../../tui/panes/sidebar/row-view"
import { pollWorktreeChanges, worktreeChanges } from "../../../tui/panes/sidebar/worktree-changes-poller"
import { useDiffInks } from "../../context/diff-inks"
import { useTheme } from "../../context/theme"

const NOOP_SUBSCRIBE = () => () => {}
const ZERO_FRAME = () => 0

export function useSpinnerFrame(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribeSpinnerFrame : NOOP_SUBSCRIBE,
    active ? spinnerFrameSnapshot : ZERO_FRAME,
  )
}

export function usePollOnClock(key: string | null | undefined, poll: (key: string) => void): void {
  useEffect(() => {
    if (!key) return
    poll(key)
    return subscribeSidebarPollClock(() => poll(key))
  }, [key, poll])
}

export function useClockTick(active: boolean): number {
  return useSyncExternalStore(
    active ? subscribeSidebarPollClock : NOOP_SUBSCRIBE,
    active ? sidebarPollClockSnapshot : ZERO_FRAME,
  )
}

const NO_CHANGES: WorktreeChanges = { added: 0, deleted: 0 }

export function useChanges(
  sources: {
    readonly worktreeChanges?: ReadonlyMap<string, WorktreeChanges | null> | null
  },
  task: SidebarRow["task"],
): WorktreeChanges | null {
  const pushed = pickPushedChanges(sources.worktreeChanges, task.worktreePath)
  const hasPushed = pushed !== null
  usePollOnClock(hasPushed ? null : task.worktreePath, pollWorktreeChanges)
  if (!task.worktreePath) return NO_CHANGES
  if (pushed === "unknown") return null
  return pushed ?? worktreeChanges(task.worktreePath)
}

export const UNKNOWN_CHANGES_MARK = "?"

export function ChangeStats(props: { readonly changes: WorktreeChanges | null }) {
  const { theme } = useTheme()
  const inks = useDiffInks()
  if (props.changes === null) {
    return (
      <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
        {UNKNOWN_CHANGES_MARK}
      </text>
    )
  }
  const ahead = props.changes.ahead ?? 0
  const behind = props.changes.behind ?? 0
  if (props.changes.added <= 0 && props.changes.deleted <= 0 && ahead <= 0 && behind <= 0) return null
  return (
    <box flexDirection="row" gap={1} flexShrink={0}>
      {ahead > 0 ? (
        <text fg={theme.success} wrapMode="none" flexShrink={0}>
          ↑{ahead}
        </text>
      ) : null}
      {props.changes.added > 0 ? (
        <text fg={inks.added} wrapMode="none" flexShrink={0}>
          +{props.changes.added}
        </text>
      ) : null}
      {props.changes.deleted > 0 ? (
        <text fg={inks.removed} wrapMode="none" flexShrink={0}>
          −{props.changes.deleted}
        </text>
      ) : null}
      {behind > 0 ? (
        <text fg={theme.warning} wrapMode="none" flexShrink={0}>
          ↓{behind}
        </text>
      ) : null}
    </box>
  )
}

export function completionStampOf(activity: TaskEngineState | undefined): number | undefined {
  return activity?.state === "turn_complete" ? activity.at : undefined
}

export function useDonePulse(completionAt: number | undefined): boolean {
  const [pulsingAt, setPulsingAt] = useState<number | null>(null)
  const seenRef = useRef<number | undefined>(undefined)
  const seeded = useRef(false)
  useEffect(() => {
    const previous = seenRef.current
    seenRef.current = completionAt
    if (!seeded.current) {
      seeded.current = true
      return
    }
    if (completionAt === undefined || completionAt === previous) return
    setPulsingAt(completionAt)
    const timer = setTimeout(() => setPulsingAt(null), DONE_PULSE_MS)
    return () => clearTimeout(timer)
  }, [completionAt])
  return pulsingAt !== null && pulsingAt === completionAt
}
