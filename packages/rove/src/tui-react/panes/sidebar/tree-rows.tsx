/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { RowToken, TaskEngineState } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { BOT_CONNECTOR } from "@sma1lboy/rove-core/bots/store.ts"
import { GENERIC_PROTOCOL } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { charWidth, displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { GLYPH_SETS } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { type DotLook, dotLook } from "@sma1lboy/rove-core/lib/pure/display/status-dots.ts"
import type { TreeGuide } from "@sma1lboy/rove-core/lib/pure/display/tree-guides.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import {
  DEFAULT_RUNNING_TITLE,
  RUNNING_TITLE_KEY,
  normalizeRunningTitle,
} from "@sma1lboy/rove-core/state/prefs/running-title.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import type { RowStatus } from "@sma1lboy/rove-daemon/daemon/tasks/row-status.ts"
import { memo, useMemo, useState, useSyncExternalStore } from "react"
import { breathColor } from "../../../tui/lib/breathe"
import { subscribeSidebarPollClock } from "../../../tui/lib/sidebar-poll-clock"
import { dotsDip, dotsGlyph, litDots } from "../../../tui/lib/status-dots"
import { ALL_BOTS, botAbout, pollBots } from "../../../tui/panes/sidebar/bot-about"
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
import { useBotWaiting } from "../../workspace/sidebar/bot-waiting"
import { useTabRowStatus, useTaskRowStatus } from "../../workspace/sidebar/row-status-sync"
import { CHEVRON_FOLDED, CHEVRON_OPEN } from "./chrome"
import { moreUrgent, useMostUrgentStatus } from "./fold-summary"
import { completionStampOf, useClockTick, useDonePulse, usePollOnClock, useSpinnerFrame } from "./row-cards"
import { MoveChip, type RowMarks, RowShell, type TreeRowShared, clusterCells, treeLabelBudget } from "./tree-row-shell"

const REMOTE_TITLE_CELLS = 12

export const SHARED_MARK = "⑂"
export const WORKTREE_MARK = "⎇"
const NO_IDS: readonly string[] = []
const FOLD_OPEN = CHEVRON_OPEN
const FOLD_CLOSED = CHEVRON_FOLDED

const NO_TOKENS: readonly RowToken[] = []
const liveTokens = (tokens: readonly RowToken[] | undefined, now: number): readonly RowToken[] =>
  tokens?.length ? tokens.filter((token) => token.expiresAt > now) : NO_TOKENS

export function rowActivity(
  task: Task,
  tabStates: ReadonlyMap<string, ReadonlyMap<string, TaskEngineState>> | undefined,
): { readonly completionAt: number | undefined; readonly at: number | undefined } {
  const activity = conversationActivity(task, tabStates)
  return { completionAt: completionStampOf(activity), at: activity && activity.at > 0 ? activity.at : undefined }
}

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

const TOLD_BY_GLYPH: readonly DotLook[] = ["idle", "done", "working"]

const botCaption = (look: DotLook, description: string, t: ReturnType<typeof useT>): string =>
  TOLD_BY_GLYPH.includes(look) ? description : `${t(`tasks.look.${look}`)} · ${description}`

function rowCaption(look: DotLook, age: string, engineName: string | null, t: ReturnType<typeof useT>): string {
  return [engineName, t(`tasks.look.${look}`), age].filter((part) => part).join(" · ")
}

function useAgeText(since: number | undefined, active: boolean): string {
  const read = () => (active && since !== undefined && Number.isFinite(since) ? relativeAge(since) : "")
  return useSyncExternalStore(active ? subscribeSidebarPollClock : NO_SUBSCRIBE, read, read)
}
const NO_SUBSCRIBE = () => () => {}

function useStateCell(args: {
  readonly task: Task
  readonly status: RowStatus | undefined
  readonly lifecycle: { readonly subagents: number } | undefined
  readonly completionAt: number | undefined
}) {
  const { theme } = useTheme()
  const baseView = useTabRowBaseView({ task: args.task, status: args.status, lifecycle: args.lifecycle })
  const frame = useSpinnerFrame(baseView.loading)
  const rowView = withSpinnerFrame(baseView, () => frame)
  const pulsing = useDonePulse(args.completionAt)
  const fg = pulsing
    ? theme.success
    : rowView.loading && rowView.tone === "primary"
      ? breathColor(theme.primary, theme.textMuted, frame)
      : toneColor(theme, rowView.tone)
  return { rowView, fg, pulsing, frame }
}

const WAITING = { kind: "needs-input", since: 0 } as const

function useTaskStateCell(
  task: Task,
  fold: TreeFold | undefined,
  lifecycle: { readonly subagents: number } | undefined,
  completionAt: number | undefined,
) {
  const alias = task.ptyAlias
  const rollup = useTaskRowStatus(task.id)
  const aliased = useTabRowStatus(alias?.taskId ?? task.id, alias?.tabId ?? "")
  const own = alias && rollup?.kind !== "busy" ? aliased : rollup
  const hidden = useMostUrgentStatus(fold?.descendantIds ?? NO_IDS, fold?.collapsed === true)
  const asks = useBotWaiting(task.id)
  const status = useMemo(() => (asks ? WAITING : moreUrgent(own, hidden)), [asks, own, hidden])
  const cell = useStateCell({ task, status, lifecycle, completionAt })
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

export const WorktreeTreeRow = memo(function WorktreeTreeRow(props: {
  readonly rowId: string
  readonly flatIndex: number
  readonly task: Task
  readonly depth?: number
  readonly guides?: readonly TreeGuide[]
  readonly level?: number
  readonly fold?: TreeFold
  readonly remote?: RemoteMark
  readonly shared: TreeRowShared
  readonly marks: RowMarks
  readonly lifecycle?: { readonly subagents: number }
  readonly completionAt?: number
  readonly activityAt?: number
  readonly jobProgress?: number
  readonly tokens?: readonly RowToken[]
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
  const moving = props.marks.moving
  const { status, rowView, fg, pulsing, frame } = useTaskStateCell(
    task,
    props.fold,
    props.lifecycle,
    props.completionAt,
  )
  const deletionPhase = task.deletion?.phase
  const deleting = deletionPhase === "queued" || deletionPhase === "running"
  const deleteFailed = deletionPhase === "error"
  const checkoutPercent = status?.kind === "busy" && status.reason === "job" ? props.jobProgress : undefined
  const checkoutText = checkoutPercent === undefined ? null : `${checkoutPercent}%`
  const deletionWord =
    deleting || deleteFailed ? t(deleteFailed ? "tasks.subtitle.deleteFailed" : "tasks.subtitle.deleting") : null
  useClockTick((props.tokens?.length ?? 0) > 0)
  const tokens = liveTokens(props.tokens, Date.now())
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
    paused: theme.textMuted,
    error: theme.error,
    done: theme.success,
    idle: theme.textMuted,
  }[look]
  const localBot = task.connector === BOT_CONNECTOR && !task.origin
  usePollOnClock(localBot ? ALL_BOTS : null, pollBots)
  const about = localBot ? botAbout(task.id) : undefined
  const twoLine = shared.twoLine === true || !!about?.description
  const engineName = task.vendor && task.vendor !== GENERIC_PROTOCOL ? engineDisplayName(task.vendor) : null
  const age = useAgeText(about?.activeAt ?? props.activityAt ?? Date.parse(task.updatedAt), twoLine)
  const botAge = about?.description && about.activeAt ? age : null
  const caption = twoLine
    ? truncateEndCells(
        about?.description ? botCaption(look, about.description, t) : rowCaption(look, age, engineName, t),
        treeLabelBudget(shared, 2 * ((props.depth ?? 1) - 1) + 1),
        charWidth,
      )
    : null
  const quiet = dots ? look === "idle" : rowView.stateGlyph === glyphs.idle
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
    (botAge ? clusterCells(botAge) : 0) +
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
    <RowShell
      rowId={props.rowId}
      flatIndex={props.flatIndex}
      guides={props.guides}
      shared={shared}
      marks={props.marks}
      twoLine={twoLine}
    >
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
          <MoveChip moving={moving} />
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
          {botAge ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {botAge}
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
})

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

export const RecentJumpRow = memo(function RecentJumpRow(props: {
  readonly rowId: string
  readonly flatIndex: number
  readonly task: Task
  readonly shared: TreeRowShared
  readonly marks: RowMarks
}) {
  const { theme } = useTheme()
  const t = useT()
  return (
    <RowShell rowId={props.rowId} flatIndex={props.flatIndex} shared={props.shared} marks={props.marks}>
      <text fg={theme.accent} wrapMode="none" width={2} flexShrink={0}>
        {"↩ "}
      </text>
      <text fg={theme.text} wrapMode="none" flexShrink={1}>
        {t("tasks.recentJump", { title: props.task.title })}
      </text>
    </RowShell>
  )
})
