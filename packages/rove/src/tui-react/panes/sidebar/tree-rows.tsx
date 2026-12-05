/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import { type TaskEngineState, liveRowTokens } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { GENERIC_PROTOCOL } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { engineNameKey } from "@sma1lboy/rove-core/engine/interactive-command.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/registry.ts"
import { charWidth, displayWidth } from "@sma1lboy/rove-core/lib/display-width.ts"
import { GLYPH_SETS } from "@sma1lboy/rove-core/lib/glyphs.ts"
import { relativeAge } from "@sma1lboy/rove-core/lib/relative-time.ts"
import { type DotLook, dotLook } from "@sma1lboy/rove-core/lib/status-dots.ts"
import type { TreeGuide } from "@sma1lboy/rove-core/lib/tree-guides.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/truncate.ts"
import {
  DEFAULT_RUNNING_TITLE,
  RUNNING_TITLE_KEY,
  normalizeRunningTitle,
} from "@sma1lboy/rove-core/state/running-title.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { RowStatus } from "@sma1lboy/rove-daemon/daemon/row-status"
import { useMemo, useState } from "react"
import { breathColor } from "../../../tui/lib/breathe"
import { dotsDip, dotsGlyph, litDots } from "../../../tui/lib/status-dots"
import { currentBranch, pollCurrentBranch } from "../../../tui/panes/sidebar/git-head"
import { remoteMarkLive, remoteRowCaption } from "../../../tui/panes/sidebar/machine-layer"
import { type SidebarRowView, buildSidebarRowView, withSpinnerFrame } from "../../../tui/panes/sidebar/row-view"
import {
  type RemoteMark,
  type TreeFold,
  rowLiveBranchPath,
  tabRowActivity,
  worktreeRowLabel,
} from "../../../tui/panes/sidebar/tree-core"
import { rowTokenTone, toneColor, truncateBranchLabel } from "../../../tui/panes/sidebar/view-core"
import { useOptionalKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { ShimmerLabel } from "../../lib/shimmer-label"
import { useGlyphs } from "../../lib/use-glyphs"
import { useTabRowStatus, useTaskRowStatus } from "../../workspace/row-status-sync"
import { CHEVRON_FOLDED, CHEVRON_OPEN } from "./chrome"
import { moreUrgent, useMostUrgentStatus } from "./fold-summary"
import { completionStampOf, useClockTick, useDonePulse, usePollOnClock, useSpinnerFrame } from "./row-cards"
import { MoveChip, RowShell, type TreeRowShared, clusterCells, treeLabelBudget } from "./tree-row-shell"

const REMOTE_TITLE_CELLS = 12

export const SHARED_MARK = "⑂"
export const WORKTREE_MARK = "⎇"
const NO_IDS: readonly string[] = []
const FOLD_OPEN = CHEVRON_OPEN
const FOLD_CLOSED = CHEVRON_FOLDED

function conversationActivity(
  task: Task,
  tabStates: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>> | undefined,
): TaskEngineState | undefined {
  const alias = task.ptyAlias
  const tabs = tabStates?.get(alias?.taskId ?? task.id)
  if (!tabs) return undefined
  if (alias) return tabRowActivity({ tabId: alias.tabId, tabActivities: tabs })
  let latest: TaskEngineState | undefined
  for (const activity of tabs.values()) if (!latest || activity.at > latest.at) latest = activity
  return latest
}

function rowCaption(
  task: Task,
  look: DotLook,
  activity: TaskEngineState | undefined,
  engineName: string | null,
  t: ReturnType<typeof useT>,
  now: number,
): string {
  const since = activity && activity.at > 0 ? activity.at : Date.parse(task.updatedAt)
  return [engineName, t(`tasks.look.${look}`), Number.isFinite(since) ? relativeAge(since, now) : null]
    .filter((part) => part)
    .join(" · ")
}

function useEngineName(task: Task): string | null {
  const kv = useOptionalKV()
  const vendor = task.vendor
  if (!vendor || vendor === GENERIC_PROTOCOL) return null
  const override = kv?.get(engineNameKey(vendor), "")
  return (typeof override === "string" && override.trim()) || engineEntry(vendor).displayName
}

function useStateCell(args: {
  readonly task: Task
  readonly status: RowStatus | undefined
  readonly lifecycle: { readonly subagents: number } | undefined
  readonly activity: TaskEngineState | undefined
}) {
  const { theme } = useTheme()
  const baseView = useTabRowBaseView({ task: args.task, status: args.status, lifecycle: args.lifecycle })
  const frame = useSpinnerFrame(baseView.loading)
  const rowView = withSpinnerFrame(baseView, () => frame)
  const pulsing = useDonePulse(completionStampOf(args.activity))
  const fg = pulsing
    ? theme.success
    : rowView.loading && rowView.tone === "primary"
      ? breathColor(theme.primary, theme.textMuted, frame)
      : toneColor(theme, rowView.tone)
  return { rowView, fg, pulsing, frame }
}

function useTaskStateCell(task: Task, shared: TreeRowShared, fold: TreeFold | undefined) {
  const alias = task.ptyAlias
  const rollup = useTaskRowStatus(task.id)
  const aliased = useTabRowStatus(alias?.taskId ?? task.id, alias?.tabId ?? "")
  const own = alias && rollup?.kind !== "busy" ? aliased : rollup
  const hidden = useMostUrgentStatus(fold?.descendantIds ?? NO_IDS, fold?.collapsed === true)
  const status = useMemo(() => moreUrgent(own, hidden), [own, hidden])
  const cell = useStateCell({
    task,
    status,
    lifecycle: shared.engineLifecycle?.get(task.id),
    activity: conversationActivity(task, shared.engineTabState),
  })
  return { status, ...cell }
}

function FoldCluster(props: { readonly task: Task; readonly fold: TreeFold; readonly shared: TreeRowShared }) {
  const { theme } = useTheme()
  const { fold } = props
  return (
    <box
      flexDirection="row"
      gap={1}
      flexShrink={0}
      onMouseUp={(evt: { stopPropagation(): void }) => {
        evt.stopPropagation()
        props.shared.onToggleFold?.(props.task.id)
      }}
    >
      <text fg={theme.textMuted} wrapMode="none">
        {fold.collapsed ? FOLD_CLOSED : FOLD_OPEN}
      </text>
      {fold.collapsed ? (
        <text fg={theme.textMuted} wrapMode="none">
          {String(fold.count)}
        </text>
      ) : null}
    </box>
  )
}

export function WorktreeTreeRow(props: {
  readonly rowId: string
  readonly flatIndex: number
  readonly task: Task
  readonly depth?: number
  readonly guides?: readonly TreeGuide[]
  readonly level?: number
  readonly fold?: TreeFold
  readonly remote?: RemoteMark
  readonly shared: TreeRowShared
}) {
  const { theme } = useTheme()
  const t = useT()
  const glyphs = useGlyphs()
  const kv = useOptionalKV()
  const shared = props.shared
  const task = props.task
  const livePath = rowLiveBranchPath(task)
  usePollOnClock(livePath, pollCurrentBranch)
  const label = worktreeRowLabel(task, livePath ? { liveBranch: currentBranch(livePath) } : {})
  const moving = shared.movingRowId === props.rowId
  const { status, rowView, fg, pulsing, frame } = useTaskStateCell(task, shared, props.fold)
  const deletionPhase = task.deletion?.phase
  const deleting = deletionPhase === "queued" || deletionPhase === "running"
  const deleteFailed = deletionPhase === "error"
  const checkoutPercent =
    status?.kind === "busy" && status.reason === "job" ? shared.taskJobs?.get(task.id)?.progress : undefined
  const checkoutText = checkoutPercent === undefined ? null : `${checkoutPercent}%`
  const deletionWord =
    deleting || deleteFailed ? t(deleteFailed ? "tasks.subtitle.deleteFailed" : "tasks.subtitle.deleting") : null
  useClockTick((shared.rowTokens?.get(task.id)?.length ?? 0) > 0)
  const tokens = liveRowTokens(shared.rowTokens, task.id, Date.now())
  const remote = props.remote
  const remoteLive = remote ? remoteMarkLive(remote) : true
  const [hovered, setHovered] = useState(false)
  const dots = glyphs === GLYPH_SETS.braille
  const cloud = remote ? glyphs.remote : null
  const remoteNote = remote && hovered ? remoteRowCaption(remote, t) : null
  const look = dotLook(status)
  useSpinnerFrame(dots && look === "waiting")
  const now = Date.now()
  const dotInk = {
    working: theme.info,
    waiting: theme.warning,
    error: theme.error,
    done: theme.success,
    idle: theme.textMuted,
  }[look]
  const twoLine = shared.twoLine === true
  const engineName = useEngineName(task)
  useClockTick(twoLine)
  const caption = twoLine
    ? truncateEndCells(
        rowCaption(task, look, conversationActivity(task, shared.engineTabState), engineName, t, now),
        treeLabelBudget(shared, 2 * ((props.depth ?? 1) - 1) + 1),
        charWidth,
      )
    : null
  const quiet = !dots && rowView.stateGlyph === glyphs.idle
  const stateText = dots ? dotsGlyph(litDots(look, now)) : rowView.stateGlyph
  const extraRepoText = task.extraRepos?.length ? `+${task.extraRepos.length}` : null
  const fold = props.fold
  const reserved =
    (quiet ? 0 : clusterCells(stateText)) +
    2 * ((props.depth ?? 1) - 1) +
    tokens.reduce((cells, token) => cells + clusterCells(token.text), 0) +
    (deletionWord ? clusterCells(deletionWord) : 0) +
    (checkoutText ? clusterCells(checkoutText) : 0) +
    (props.level !== undefined ? clusterCells(String(props.level)) : 0) +
    (extraRepoText ? clusterCells(extraRepoText) : 0) +
    (fold
      ? clusterCells(fold.collapsed ? FOLD_CLOSED : FOLD_OPEN) + (fold.collapsed ? clusterCells(String(fold.count)) : 0)
      : 0) +
    (cloud ? clusterCells(cloud) : 0) +
    (task.pinned === true ? 2 : 0) +
    (moving ? clusterCells(t("tasks.moveChip").trim()) : 0)
  const budget = treeLabelBudget(shared, reserved)
  const noteCells = remoteNote ? Math.max(0, budget - Math.min(displayWidth(label), REMOTE_TITLE_CELLS) - 1) : 0
  const remoteText = remoteNote && noteCells > 2 ? truncateEndCells(remoteNote, noteCells, charWidth) : null
  const shimmer =
    rowView.loading &&
    !pulsing &&
    normalizeRunningTitle(kv?.get(RUNNING_TITLE_KEY, DEFAULT_RUNNING_TITLE)) === "shimmer"
  const clipped = truncateEndCells(label, budget - (remoteText ? displayWidth(remoteText) + 1 : 0), charWidth)
  return (
    <RowShell rowId={props.rowId} flatIndex={props.flatIndex} guides={props.guides} shared={shared} twoLine={twoLine}>
      {/* biome-ignore lint/a11y/useKeyWithMouseEvents: a terminal box takes no focus; where a task runs is a mouse-over detail */}
      <box
        flexDirection="column"
        flexGrow={1}
        flexShrink={1}
        onMouseOver={() => setHovered(true)}
        onMouseOut={() => setHovered(false)}
      >
        <box flexDirection="row" paddingRight={1} gap={1}>
          <text
            fg={task.origin?.stale || !remoteLive ? theme.textMuted : theme.text}
            attributes={pulsing ? TextAttributes.BOLD : undefined}
            wrapMode="none"
            flexBasis={0}
            flexGrow={1}
            flexShrink={1}
          >
            {shimmer ? (
              <ShimmerLabel label={clipped} tick={frame} muted={theme.textMuted} accent={theme.primary} />
            ) : (
              clipped
            )}
          </text>
          {task.pinned === true ? (
            <text fg={theme.warning} wrapMode="none" flexShrink={0}>
              ▴
            </text>
          ) : null}
          {tokens.map((token) => (
            <text
              key={`${token.source}\u0000${token.key}`}
              fg={token.tone ? toneColor(theme, rowTokenTone(token.tone)) : theme.textMuted}
              wrapMode="none"
              flexShrink={0}
            >
              {token.text}
            </text>
          ))}
          {deletionWord ? (
            <text fg={deleteFailed ? theme.error : theme.textMuted} wrapMode="none" flexShrink={0}>
              {deletionWord}
            </text>
          ) : null}
          <MoveChip rowId={props.rowId} shared={shared} />
          {checkoutText ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {checkoutText}
            </text>
          ) : null}
          {extraRepoText ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {extraRepoText}
            </text>
          ) : null}
          {fold ? <FoldCluster task={task} fold={fold} shared={shared} /> : null}
          {props.level !== undefined ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {String(props.level)}
            </text>
          ) : null}
          {remoteText ? (
            <text fg={remoteLive ? theme.textMuted : theme.warning} wrapMode="none" flexShrink={0}>
              {remoteText}
            </text>
          ) : null}
          {cloud ? (
            <text fg={remoteLive ? theme.textMuted : theme.warning} wrapMode="none" flexShrink={0}>
              {cloud}
            </text>
          ) : null}
          {quiet ? null : (
            <text
              fg={dots && !pulsing ? dotInk : fg}
              attributes={pulsing ? TextAttributes.BOLD : dots && dotsDip(look, now) ? TextAttributes.DIM : undefined}
              wrapMode="none"
              flexShrink={0}
            >
              {stateText}
            </text>
          )}
        </box>
        {caption === null ? null : (
          <text fg={theme.textMuted} wrapMode="none">
            {caption}
          </text>
        )}
      </box>
    </RowShell>
  )
}

export function useTabRowBaseView(args: {
  readonly task: Task
  readonly status: RowStatus | undefined
  readonly lifecycle: { readonly subagents: number } | undefined
}): SidebarRowView {
  const t = useT()
  const glyphs = useGlyphs()
  const { task, status, lifecycle } = args
  return useMemo(() => {
    void t
    return buildSidebarRowView({
      task,
      status,
      lifecycle,
      spinnerFrame: 0,
      subtitleBudget: 0,
      truncateBranch: truncateBranchLabel,
      glyphs,
    })
  }, [task, status, lifecycle, t, glyphs])
}

export function RecentJumpRow(props: {
  readonly rowId: string
  readonly flatIndex: number
  readonly task: Task
  readonly shared: TreeRowShared
}) {
  const { theme } = useTheme()
  const t = useT()
  return (
    <RowShell rowId={props.rowId} flatIndex={props.flatIndex} shared={props.shared}>
      <text fg={theme.accent} wrapMode="none" width={2} flexShrink={0}>
        {"↩ "}
      </text>
      <text fg={theme.text} wrapMode="none" flexShrink={1}>
        {t("tasks.recentJump", { title: props.task.title })}
      </text>
    </RowShell>
  )
}
