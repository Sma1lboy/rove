import type {
  RailGroupHeaderSlotData,
  RailRowSlotData,
  ThemePackageManifest,
} from "@sma1lboy/rove-core/theme/package/index.ts"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Mark } from "@sma1lboy/rove-ui/glyph.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type SwipeAction, SwipeRow } from "@sma1lboy/rove-ui/swipe-row.tsx"
import type { MouseEvent, ReactNode } from "react"
import { memo } from "react"
import type { RowStatus, TabRow, TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { type BotLine, botLine, botPose, freshBots, isBot, isConversation } from "../bots/bots.ts"
import { ConversationFace } from "../bots/conversations/conversation-head.tsx"
import { t, useLocale } from "../i18n/index.ts"
import { BotAsks } from "../inbox/bot-asks.tsx"
import { todoCount } from "../kanban/task-todos.ts"
import { pressing } from "../lib/press/once.ts"
import { CloudMark } from "../machines/machines-view.tsx"
import { StartsChip } from "../new-session/starts-chip.tsx"
import { PrChip } from "../review/pr-chip.tsx"
import { useMode } from "../sessions/task-colors.ts"
import type { Mode } from "../settings/prefs-theme.ts"
import { useStatusMarkStyle } from "../shell/status-mark.ts"
import { tc } from "../shell/tui-copy.ts"
import { useSelector } from "../store.ts"
import { engineColorForPack } from "../theme-package/apply.ts"
import { ThemeSlot } from "../theme-package/declarative.tsx"
import { useActiveThemePackage } from "../theme-package/runtime.ts"
import { ownWorktree } from "../theme-package/slot-extras.ts"
import { EngineIcon, type EngineIconData } from "../ui/brand/engine-icon.tsx"
import {
  BOT_AVATAR_LAND,
  BOT_AVATAR_ROW,
  BOT_ROW,
  BOT_ROW_SUB,
  BOT_ROW_TEXT,
  BOT_TROUBLE,
  BOT_UNREAD,
} from "../ui/chat/bot.ts"
import { GroupActions } from "../ui/rail/project-actions.tsx"
import { CHILD_INDENT, FOLD_OPEN, FOLD_TOGGLE, RAIL_CURSOR, guideClass, projectHead } from "../ui/rail/rail.ts"
import { CHIPS, ROW_TITLE_RAIL, ROW_TITLE_RUNNING, rowClass } from "../ui/rail/row.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import type { TreeGuide } from "./rail-blocks.ts"
import type { RowPlace } from "./rail-drag.ts"
import { agentless, statusMark } from "./rail-glyphs.ts"
import { stateOf } from "./rail-states.ts"
import { BOTS_KEY, type NavRow, type RowFold } from "./rail.ts"
import { useRowTip } from "./row-tip.tsx"
import { RowTokens } from "./row-tokens.tsx"

export interface RailRowProps {
  row: Exclude<NavRow, { kind: "pane" | "round" }>
  guides?: readonly TreeGuide[]
  repo?: string
  cloud: string | null
  tabs?: readonly TabRow[]
  engineIcon?: EngineIconData | undefined
  count?: number
  selected: boolean
  cursor: boolean
  moving: boolean
  stale: boolean
  drag?: boolean
  dragging: boolean
  place: RowPlace
  collapsed?: boolean
  onNewTask?: () => void
  onNewGroup?: (() => void) | undefined
  onClick: (e?: MouseEvent) => void
  onWarm?: (() => void) | undefined
  onWarmNow?: (() => void) | undefined
  onWarmCancel?: (() => void) | undefined
  onMenu: (e: MouseEvent) => void
  prTasks?: readonly TaskRow[]
  rollup?: RowStatus | undefined
  asks?: number
  onAsks?: (botId: string) => void
  onToggleFold: () => void
  swipe?: { left?: SwipeAction; right: SwipeAction }
}

function sameFold(a: RowFold | undefined, b: RowFold | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.count === b.count &&
    a.collapsed === b.collapsed &&
    a.descendantIds.length === b.descendantIds.length &&
    a.descendantIds.every((id, i) => id === b.descendantIds[i])
  )
}

function sameNavRow(a: RailRowProps["row"], b: RailRowProps["row"]): boolean {
  if (a === b) return true
  if (a.kind !== b.kind || a.id !== b.id || a.machine !== b.machine) return false
  if (a.kind === "task" && b.kind === "task") {
    return (
      a.task === b.task &&
      a.depth === b.depth &&
      a.attempt === b.attempt &&
      a.level === b.level &&
      sameFold(a.fold, b.fold)
    )
  }
  if (a.kind === "project" && b.kind === "project") {
    return a.label === b.label && a.repo === b.repo && a.noProject === b.noProject
  }
  if (a.kind === "state" && b.kind === "state") {
    return a.label === b.label && a.parent === b.parent
  }
  return false
}

function sameList<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  return a.every((item, i) => item === b[i])
}

function samePlace(a: RowPlace, b: RowPlace): boolean {
  return (
    a["data-row"] === b["data-row"] &&
    a["data-lifted"] === b["data-lifted"] &&
    a.style?.transform === b.style?.transform
  )
}

export function sameRailRowProps(a: RailRowProps, b: RailRowProps): boolean {
  return (
    a.selected === b.selected &&
    a.cursor === b.cursor &&
    a.moving === b.moving &&
    a.stale === b.stale &&
    a.dragging === b.dragging &&
    a.collapsed === b.collapsed &&
    a.count === b.count &&
    a.asks === b.asks &&
    a.onAsks === b.onAsks &&
    a.cloud === b.cloud &&
    a.repo === b.repo &&
    a.tabs === b.tabs &&
    a.engineIcon === b.engineIcon &&
    (a.rollup === b.rollup || (a.rollup?.kind === b.rollup?.kind && a.rollup?.since === b.rollup?.since)) &&
    a.drag === b.drag &&
    a.onNewTask === b.onNewTask &&
    a.onNewGroup === b.onNewGroup &&
    a.onClick === b.onClick &&
    a.onWarm === b.onWarm &&
    a.onWarmNow === b.onWarmNow &&
    a.onWarmCancel === b.onWarmCancel &&
    a.onMenu === b.onMenu &&
    a.onToggleFold === b.onToggleFold &&
    (a.swipe === b.swipe ||
      (a.swipe !== undefined &&
        b.swipe !== undefined &&
        a.swipe.left?.label === b.swipe.left?.label &&
        a.swipe.right.label === b.swipe.right.label)) &&
    samePlace(a.place, b.place) &&
    sameList(a.guides, b.guides) &&
    sameList(a.prTasks, b.prTasks) &&
    sameNavRow(a.row, b.row)
  )
}

function RailRowThemedSlot({
  props,
  manifest,
  fallback,
}: {
  props: RailRowProps
  manifest: ThemePackageManifest
  fallback: ReactNode
}) {
  const mode = useMode()
  return <ThemeSlot slot="rail.row" data={rowSlotData(props, manifest, mode)} fallback={fallback} />
}

function RailRowInner(props: RailRowProps) {
  useLocale()
  const { row } = props
  const pack = useActiveThemePackage()
  const tip = useRowTip(row.kind === "task" ? row.task.label : "", props.cursor && row.kind === "task")
  const cursor = props.cursor ? RAIL_CURSOR : ""
  if (row.kind === "project" || row.kind === "state") {
    const head = (
      <h2
        className={projectHead({
          moving: props.moving,
          dragging: props.dragging,
          grab: props.drag === true,
          section: row.kind === "state" && row.parent !== undefined,
        })}
        onContextMenu={props.onMenu}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") e.stopPropagation()
        }}
        {...props.place}
        {...(props.drag ? { "data-drag": "" } : {})}
      >
        <GroupActions
          bots={row.id === `project:${BOTS_KEY}`}
          label={row.label}
          repo={row.kind === "project" && !row.noProject && row.id !== `project:${BOTS_KEY}` ? row.repo : undefined}
          view={row.kind === "project" ? row.id : row.parent}
          collapsed={!!props.collapsed}
          onToggle={props.onClick}
          onNewTask={props.onNewTask}
          onNewGroup={props.onNewGroup}
        />
      </h2>
    )
    if (!pack?.manifest.slots?.["rail.groupHeader"]) return head
    return <ThemeSlot slot="rail.groupHeader" data={groupSlotData(props)} fallback={head} />
  }
  const task = row.task
  const running = task.rowStatus?.kind === "running"
  const count = todoCount(task)
  const markStyle = useStatusMarkStyle()
  const noAgent = agentless(task, props.tabs)
  const byEngine = markStyle === "engine" && !noAgent
  const status = row.fold?.collapsed ? props.rollup : task.rowStatus
  const bot = isBot(task)
  const fresh = useSelector(freshBots, (ids) => ids.has(task.id))
  const waiting = useSelector(pressing, (p) => p[task.id])
  const title = (
    <span className={`${ROW_TITLE_RAIL} ${props.stale ? "text-subtle" : ""} ${running ? ROW_TITLE_RUNNING : ""}`}>
      {row.attempt ?? task.label}
    </span>
  )
  const action = botPose(task, props.asks, status)
  const line = bot ? botLine(task, props.asks, status) : null
  const button = (
    <button
      type="button"
      ref={tip.ref}
      className={`group/row ${rowClass({ selected: props.selected, moving: props.moving, lifted: props.dragging, grab: props.drag === true, size: "rail" })} ${cursor} ${bot ? BOT_ROW : ""}`}
      onClick={props.onClick}
      onContextMenu={props.onMenu}
      data-pressing={waiting ? task.id : undefined}
      aria-busy={waiting ? true : undefined}
      onPointerDown={() => {
        props.onWarmNow?.()
      }}
      onPointerEnter={(e) => {
        tip.onPointerEnter(e)
        props.onWarm?.()
      }}
      onPointerLeave={() => {
        tip.onPointerLeave()
        props.onWarmCancel?.()
      }}
      {...props.place}
      {...(props.drag ? { "data-drag": "" } : {})}
    >
      {props.guides && (
        <span className={CHILD_INDENT} aria-hidden="true">
          {props.guides.map((guide, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity
            <span key={i} className={guideClass(guide)} />
          ))}
        </span>
      )}
      {bot && (
        <BotAvatar
          task={task}
          action={action}
          className={fresh ? `${BOT_AVATAR_ROW} ${BOT_AVATAR_LAND}` : BOT_AVATAR_ROW}
        />
      )}
      {isConversation(task) && <ConversationFace task={task} />}
      {!bot && !isConversation(task) && markStyle !== "dots" && (
        <EngineIcon
          icon={props.engineIcon}
          name={task.engine?.name}
          status={byEngine ? statusMark(status) : undefined}
          blank={noAgent}
        />
      )}
      {bot ? (
        <span className={BOT_ROW_TEXT}>
          {title}
          {line && (
            <BotLineText line={line} onAsks={props.asks && props.onAsks ? () => props.onAsks?.(task.id) : undefined} />
          )}
        </span>
      ) : (
        title
      )}
      <span className={`${CHIPS} ml-auto items-center`}>
        <RowTokens tokens={task.rowTokens} />
        {props.repo && <span className="max-w-24 truncate text-subtle">{props.repo}</span>}
        {row.level !== undefined && <span className="text-subtle">{row.level}</span>}
        {(task.extraRepoCount ?? 0) > 0 && (
          <span
            className="text-subtle"
            title={t(task.extraRepoCount === 1 ? "rail.extraReposOne" : "rail.extraRepos", {
              count: task.extraRepoCount ?? 0,
            })}
          >
            +{task.extraRepoCount}
          </span>
        )}
        {count && (
          <span
            className="text-subtle tabular-nums"
            title={t(count.total === 1 ? "rail.todosOne" : "rail.todos", count)}
          >
            {count.done}/{count.total}
          </span>
        )}
        {row.fold && <FoldToggle fold={row.fold} onToggle={props.onToggleFold} />}
        {task.kept && (
          <span className="text-primary" title={t("compare.kept")}>
            <Mark is="check" />
          </span>
        )}
        {task.pinned && !bot && <Mark is="pin" className="translate-y-px text-display text-subtle" />}
        {task.startsAt && <StartsChip at={task.startsAt} />}
        <PrChip tasks={props.prTasks ?? [task]} onOpen={tip.hide} />
        {props.cloud && <CloudMark label={props.cloud} onOpen={tip.hide} />}
        {waiting ? (
          <span className="[animation:fade-in_140ms_ease-out_300ms_backwards]" title={waiting}>
            <Dots />
          </span>
        ) : line ? (
          line.unread && <BotUnread />
        ) : (
          !byEngine && <StatusGlyph status={status} />
        )}
      </span>
    </button>
  )
  const rowNode = props.swipe ? (
    <SwipeRow left={props.swipe.left} right={props.swipe.right} ground="paper">
      {button}
    </SwipeRow>
  ) : (
    button
  )
  if (!pack?.manifest.slots?.["rail.row"]) return rowNode
  return <RailRowThemedSlot props={props} manifest={pack.manifest} fallback={rowNode} />
}

export const RailRow = memo(RailRowInner, sameRailRowProps)

type RowProps = RailRowProps

export function groupSlotData(props: RowProps): RailGroupHeaderSlotData {
  const row = props.row as Extract<NavRow, { kind: "project" | "state" }>
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    repo: row.kind === "project" && !row.noProject ? row.repo : undefined,
    count: props.count ?? 0,
    collapsed: !!props.collapsed,
    onToggle: () => props.onClick(),
    onNewTask: props.onNewTask,
  }
}

export function rowSlotData(props: RowProps, manifest: ThemePackageManifest | undefined, mode: Mode): RailRowSlotData {
  const row = props.row as Extract<NavRow, { kind: "task" }>
  const task = row.task
  const status = row.fold?.collapsed ? props.rollup : task.rowStatus
  const diffStats =
    task.changes && !("unreadable" in task.changes)
      ? { files: task.changes.added + task.changes.deleted, added: task.changes.added, removed: task.changes.deleted }
      : undefined
  const ageMs = task.activity?.forMs
  const ageSeconds = Math.max(1, Math.round((ageMs ?? 0) / 1000))
  const ageMinutes = Math.round((ageMs ?? 0) / 60_000)
  const age =
    ageMs === undefined
      ? undefined
      : ageSeconds < 60
        ? `${ageSeconds}s`
        : ageMinutes < 60
          ? `${ageMinutes}m`
          : `${Math.round(ageMinutes / 60)}h`
  return {
    id: task.id,
    title: row.attempt ?? task.label,
    branch: task.branch || undefined,
    repo: props.repo ?? (task.repo ? task.repo.split("/").pop() : undefined),
    worktree: ownWorktree(task),
    engineId: task.engine?.id ?? undefined,
    engineName: task.engine?.name,
    model: task.model,
    engineFamily: task.engine?.protocol,
    engineColor: engineColorForPack(manifest, task.engine, mode),
    statusKind: status?.kind ?? "idle",
    statusLabel: status?.kind ?? "idle",
    state: stateOf(task),
    selected: props.selected,
    cursor: props.cursor,
    stale: props.stale,
    pinned: Boolean(task.pinned),
    depth: row.depth,
    pr: task.pr?.number ? { number: task.pr.number, state: task.pr.lifecycle, url: task.pr.url } : undefined,
    todos: todoCount(task) ?? undefined,
    tokens: task.rowTokens?.map((tok) => ({ key: tok.source, text: tok.text })),
    age,
    cloud: props.cloud,
    diffStats,
    onSelect: () => props.onClick(),
    onMenu: (event) => props.onMenu(event as MouseEvent),
  }
}

export function BotUnread() {
  return <span className={BOT_UNREAD} role="img" aria-label={t("bots.unread")} />
}

export function BotLineText(props: { line: BotLine; onAsks?: (() => void) | undefined; className?: string }) {
  const { line } = props
  if (!line.text && !line.trouble) return null
  return (
    <span className={`${props.className ?? BOT_ROW_SUB} ${line.kind === "working" ? "text-primary" : ""}`}>
      {line.trouble && (
        <span className={BOT_TROUBLE} role="img" aria-label={line.trouble} title={line.trouble}>
          <Icon name="alert-triangle" size="xs" />
        </span>
      )}
      <BotAsks label={line.text} className="" onOpen={line.kind === "waiting" ? props.onAsks : undefined} />
    </span>
  )
}

function FoldToggle(props: { fold: { count: number; collapsed: boolean }; onToggle: () => void }) {
  const { collapsed } = props.fold
  const label = tc("tasks", collapsed ? "menu.expandChildren" : "menu.collapseChildren")
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: a button cannot nest in the row's button; the row's menu entry is the keyboard path
    // biome-ignore lint/a11y/useSemanticElements: same reason: the row is itself a button
    <span
      role="button"
      tabIndex={-1}
      aria-label={label}
      aria-expanded={!collapsed}
      className={`${FOLD_TOGGLE} ${collapsed ? "" : FOLD_OPEN}`}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        props.onToggle()
      }}
    >
      {collapsed && props.fold.count}
      <Chevron right={collapsed} />
    </span>
  )
}
