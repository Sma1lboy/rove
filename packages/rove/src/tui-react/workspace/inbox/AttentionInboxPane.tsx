/** @jsxImportSource @opentui/react */

import { type RGBA, TextAttributes } from "@opentui/core"
import type {
  AttentionInboxItem,
  RemoteOrchestrator,
  TaskEngineState,
  WorktreeChangesMap,
} from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type Handoff, gateDeliveryText, handoffOf, itemStateKey } from "@sma1lboy/rove-client/lib/inbox.ts"
import { sidebarProjectLabel } from "@sma1lboy/rove-client/sidebar/groups.ts"
import { approxCharCells } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import type { GlyphSet } from "@sma1lboy/rove-core/lib/pure/display/glyphs.ts"
import { relativeAge } from "@sma1lboy/rove-core/lib/pure/display/relative-time.ts"
import { truncateEndCells } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import { tabTitleStable } from "@sma1lboy/rove-core/tabs/terminal-tab-split.ts"
import { DEFAULT_TASK_VENDOR, type Task } from "@sma1lboy/rove-core/types/task.ts"
import { useEffect, useMemo, useState } from "react"
import { breathGlyph } from "../../../tui/lib/breathe"
import { useDiffInks } from "../../context/diff-inks"
import { bindByIds } from "../../context/keybindings"
import { type KVContext, useKV } from "../../context/kv"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useBindings } from "../../lib/keymap"
import { useAccessor } from "../../lib/use-accessor"
import { useGlyphs } from "../../lib/use-glyphs"
import { useRowCursor } from "../../lib/use-row-cursor"
import { useSpinnerFrame } from "../../lib/use-spinner-frame"
import { useTerminalSize } from "../../lib/use-terminal-size"
import { type DialogContext, useDialog } from "../../ui/dialog"
import { resolveRowSelectionChrome } from "../../ui/row-selection-chrome"
import { activeTabIdFor, knownTaskTab, tabsRevision, taskTabExists } from "../tabs/terminal-tabs-shared"
import {
  type InboxRow,
  attentionInboxCounts,
  clampSelectableRow,
  fitInboxRows,
  inboxCountText,
  inboxRows,
  isAttentionInboxItemAvailable,
  nextSelectableRow,
  partitionAttentionInboxAvailability,
} from "./attention-inbox-core"
import { GATE_ANSWERED_STATE_KEY, itemColor, itemGlyph, quotaResumeNote, reportMissingNote } from "./inbox-item-view"
import { readInboxVisits } from "./inbox-visits"

function isDismissible(row: InboxRow | undefined): boolean {
  if (row?.kind !== "attention") return false
  return row.item.state !== "decision_needed" && !row.item.detail?.gate
}

const DIALOG_CHROME_ROWS = 10
const AGE_REFRESH_MS = 30_000
const IDENTITY_FLOOR_CELLS = 16

function taskTabLabel(taskId: string | null, tabId: string | null, task: Task | undefined, kv: KVContext): string {
  const tab = tabId && taskId ? knownTaskTab(kv, taskId, tabId) : undefined
  return tab ? tabTitleStable(tab, task?.vendor ?? DEFAULT_TASK_VENDOR) : ""
}

function tabLabel(
  item: AttentionInboxItem,
  task: Task | undefined,
  kv: KVContext,
): { label: string; available: boolean } {
  return {
    label: taskTabLabel(item.taskId, item.tabId, task, kv),
    available: isAttentionInboxItemAvailable(item, task, (tabId) =>
      item.taskId === null ? undefined : taskTabExists(kv, item.taskId, tabId),
    ),
  }
}

function runningBadge(opts: {
  activity: TaskEngineState | undefined
  task: Task
  frame: number
  glyphs: GlyphSet
  theme: ReturnType<typeof useTheme>["theme"]
  t: ReturnType<typeof useT>
}): { glyph: string; label: string; color: RGBA } | undefined {
  if (opts.activity?.state !== "running") return undefined
  return {
    glyph: breathGlyph(opts.glyphs.spinner, opts.frame),
    label: opts.t("workspace.inbox.state.running"),
    color: opts.theme.textMuted,
  }
}

function InboxCard(props: {
  identity: string
  subtitle: string
  handoff?: Handoff | null
  badge?: { glyph: string; label: string; color: RGBA }
  age: string
  active: boolean
  onOpen: () => void
}) {
  const { theme } = useTheme()
  const inks = useDiffInks()
  const t = useT()
  const dimensions = useTerminalSize()
  const rowCells = Math.min(80, dimensions.width - 2) - 6
  const ageText = `  ${props.age}`
  const fullBadge = props.badge ? ` ${props.badge.glyph} ${props.badge.label}` : ""
  const cells = (s: string): number => [...s].reduce((n, ch) => n + approxCharCells(ch.codePointAt(0) ?? 0), 0)
  const identityRoom = rowCells - cells(ageText) - cells(fullBadge)
  const dropLabel = props.badge !== undefined && identityRoom < IDENTITY_FLOOR_CELLS
  const badgeText = props.badge ? (dropLabel ? ` ${props.badge.glyph}` : fullBadge) : ""
  const identity = truncateEndCells(props.identity, rowCells - cells(ageText) - cells(badgeText), approxCharCells)
  const added = props.handoff?.added ? ` +${props.handoff.added}` : ""
  const deleted = props.handoff?.deleted ? ` −${props.handoff.deleted}` : ""
  const count = props.handoff?.files ?? 0
  const files =
    count === 0 ? "" : ` ${count === 1 ? t("workspace.inbox.oneFile") : t("workspace.inbox.files", { count })}`
  const context = [props.subtitle, props.handoff?.summary].filter(Boolean).join(" · ")
  const subtitle = truncateEndCells(context, rowCells - cells(added) - cells(deleted) - cells(files), approxCharCells)
  const selection = resolveRowSelectionChrome(theme, { cursor: props.active })
  return (
    <box
      flexDirection="row"
      paddingRight={1}
      backgroundColor={selection.backgroundColor}
      onMouseUp={(event: { stopPropagation(): void }) => {
        event.stopPropagation()
        props.onOpen()
      }}
    >
      <box flexDirection="column" flexShrink={0} paddingRight={1}>
        <text fg={selection.markerColor} wrapMode="none">
          {selection.marker}
        </text>
        <text fg={selection.markerColor} wrapMode="none">
          {selection.marker}
        </text>
      </box>
      <box flexDirection="column" flexBasis={0} flexGrow={1} flexShrink={1}>
        <box flexDirection="row">
          <text
            fg={theme.text}
            attributes={props.active ? TextAttributes.BOLD : undefined}
            wrapMode="none"
            flexBasis={0}
            flexGrow={1}
            flexShrink={1}
          >
            {identity}
          </text>
          {props.badge ? (
            <text fg={props.badge.color} wrapMode="none" flexShrink={0}>
              {badgeText}
            </text>
          ) : null}
          <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
            {ageText}
          </text>
        </box>
        <box flexDirection="row">
          <text fg={theme.textMuted} wrapMode="none" flexBasis={0} flexGrow={1} flexShrink={1}>
            {subtitle}
          </text>
          {added ? (
            <text fg={inks.added} wrapMode="none" flexShrink={0}>
              {added}
            </text>
          ) : null}
          {deleted ? (
            <text fg={inks.removed} wrapMode="none" flexShrink={0}>
              {deleted}
            </text>
          ) : null}
          {files ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {files}
            </text>
          ) : null}
        </box>
      </box>
    </box>
  )
}

export function AttentionInboxPane(props: {
  items: readonly AttentionInboxItem[]
  tasks: readonly Task[]
  kv: KVContext
  selectedId?: string | null
  engineStates?: ReadonlyMap<string, TaskEngineState>
  worktreeChanges?: WorktreeChangesMap | null
  onOpen: (item: AttentionInboxItem, available: boolean) => void
  onOpenTask: (taskId: string, tabId: string | null) => void
  onDelete: (item: AttentionInboxItem) => void
  onLater?: (item: AttentionInboxItem) => void
  onClose: () => void
}) {
  const { theme } = useTheme()
  const t = useT()
  const dimensions = useTerminalSize()
  const [now, setNow] = useState(() => Date.now())
  const tabsRev = useAccessor(tabsRevision)
  const { availableItems } = useMemo(() => {
    void tabsRev
    return partitionAttentionInboxAvailability(props.items, props.tasks, (taskId, tabId) =>
      taskTabExists(props.kv, taskId, tabId),
    )
  }, [props.items, props.tasks, props.kv, tabsRev])
  const visits = useMemo(() => readInboxVisits(props.kv), [props.kv])
  const selectedTabId = props.selectedId ? activeTabIdFor(props.selectedId) : null
  const rows = useMemo(() => {
    void tabsRev
    return inboxRows(availableItems, props.tasks, {
      selectedId: props.selectedId,
      selectedTabId,
      visits,
      tabExists: (taskId, tabId) => taskTabExists(props.kv, taskId, tabId),
    })
  }, [availableItems, props.tasks, props.selectedId, selectedTabId, visits, props.kv, tabsRev])
  const [safeCursor, setCursor] = useRowCursor(
    rows,
    (row) => (row.kind === "header" ? null : row.id),
    clampSelectableRow,
  )
  const counts = attentionInboxCounts(availableItems)
  const anyRunning = rows.some(
    (row) => row.kind === "recent" && props.engineStates?.get(row.task.id)?.state === "running",
  )
  const spinnerFrame = useSpinnerFrame(anyRunning)
  const glyphs = useGlyphs()
  const { visible, hiddenAbove, hiddenBelow } = fitInboxRows(rows, safeCursor, dimensions.height - DIALOG_CHROME_ROWS)
  const handoff = (task: Task | undefined) => {
    const changes = task && props.worktreeChanges?.get(task.worktreePath)
    return task ? handoffOf(task.report, task.prStatus, changes === "no-repo" ? null : changes) : null
  }
  const repos = [...new Set(props.tasks.map((task) => task.repo))]

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), AGE_REFRESH_MS)
    return () => clearInterval(timer)
  }, [])

  function move(delta: 1 | -1): void {
    if (rows.length === 0) return
    setCursor((index) => nextSelectableRow(rows, index, delta))
  }

  function selected(): InboxRow | undefined {
    return rows[safeCursor]
  }

  function open(row: InboxRow): void {
    if (row.kind === "recent") {
      props.onOpenTask(row.task.id, row.tabId)
      return
    }
    if (row.kind !== "attention") return
    const task = props.tasks.find((candidate) => candidate.id === row.item.taskId)
    props.onOpen(row.item, tabLabel(row.item, task, props.kv).available)
  }

  useBindings(() => ({
    bindings: bindByIds({
      "inbox.nav": (_event, slot) => move((slot ?? 0) % 2 === 0 ? 1 : -1),
      "inbox.open": () => {
        const row = selected()
        if (row) open(row)
      },
      "inbox.later": () => {
        const row = selected()
        if (row?.kind !== "attention" || !isDismissible(row) || !props.onLater) return
        props.onLater(row.item)
        move(1)
      },
      "inbox.delete": () => {
        const row = selected()
        if (row?.kind === "attention" && isDismissible(row)) props.onDelete(row.item)
      },
      "inbox.deleteAll": () => {
        for (const row of rows)
          if (row.kind === "attention" && !row.item.later && isDismissible(row)) props.onDelete(row.item)
      },
    }),
  }))

  const current = selected()
  const selectedItem = current?.kind === "attention" ? current.item : undefined
  return (
    <box flexDirection="column" paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" flexShrink={0} justifyContent="space-between">
        <box flexDirection="row">
          <text fg={theme.focusAccent} attributes={TextAttributes.BOLD} wrapMode="none">
            {t("workspace.inbox.title")}
          </text>
          <text fg={theme.textMuted} wrapMode="none">{` ${inboxCountText(counts)}`}</text>
        </box>
        <text fg={theme.textMuted} wrapMode="none" onMouseUp={props.onClose}>
          esc
        </text>
      </box>
      {rows.length === 0 ? (
        <box paddingTop={1} paddingBottom={1}>
          <text fg={theme.textMuted} wrapMode="none">
            {t("workspace.inbox.empty")}
          </text>
        </box>
      ) : (
        <box flexDirection="column" gap={1} paddingTop={1} paddingBottom={1}>
          {hiddenAbove > 0 ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {t("workspace.inbox.more", { count: String(hiddenAbove) })}
            </text>
          ) : null}
          {visible.map((row) => {
            const absoluteIndex = rows.indexOf(row)
            if (row.kind === "header") {
              return (
                <text key={row.id} fg={theme.textMuted} attributes={TextAttributes.BOLD} wrapMode="none" flexShrink={0}>
                  {t(`workspace.inbox.section.${row.section}`)}
                </text>
              )
            }
            const active = absoluteIndex === safeCursor
            const openRow = () => {
              setCursor(absoluteIndex)
              open(row)
            }
            if (row.kind === "recent") {
              const project = sidebarProjectLabel(row.task.repo, repos)
              const title = row.task.title
              const tab = taskTabLabel(row.task.id, row.tabId, row.task, props.kv)
              return (
                <InboxCard
                  key={row.id}
                  identity={tab ? `${project} › ${tab}` : title === project ? project : `${project} › ${title}`}
                  subtitle={title}
                  handoff={handoff(row.task)}
                  badge={runningBadge({
                    activity: props.engineStates?.get(row.task.id),
                    task: row.task,
                    frame: spinnerFrame,
                    glyphs,
                    theme,
                    t,
                  })}
                  age={relativeAge(row.at, now)}
                  active={active}
                  onOpen={openRow}
                />
              )
            }
            const item = row.item
            const task = props.tasks.find((candidate) => candidate.id === item.taskId)
            const tab = tabLabel(item, task, props.kv)
            const routine = item.detail?.routine
            const gate = item.detail?.gate
            const title = routine?.name ?? task?.title ?? item.taskId ?? ""
            const resumeNote = quotaResumeNote(item.state, task, t) ?? reportMissingNote(item)
            const contextLine = resumeNote ? `${title} · ${resumeNote}` : title
            const project = task ? sidebarProjectLabel(task.repo, repos) : ""
            const identity = tab.label ? `${project} › ${tab.label}` : project || title
            return (
              <InboxCard
                key={row.id}
                identity={
                  routine
                    ? `${t("automations.title")} › ${routine.name}`
                    : gate?.undelivered
                      ? `${identity} · ${gate.question}`
                      : identity
                }
                subtitle={
                  routine
                    ? (routine.error ?? routine.status)
                    : gate?.undelivered && !gate.sending
                      ? gateDeliveryText(gate, (key, params) => t(`workspace.${key}`, params))
                      : gate
                        ? gate.question
                        : contextLine
                }
                handoff={routine || gate ? null : handoff(task)}
                badge={{
                  glyph: gate?.undelivered ? glyphs.done : itemGlyph(item.state, glyphs),
                  label: gate?.undelivered
                    ? gate.sending
                      ? t("workspace.inbox.delivery.sending")
                      : t(GATE_ANSWERED_STATE_KEY)
                    : t(itemStateKey(item.state, item.detail)),
                  color: itemColor(item.state, theme),
                }}
                age={`${item.unread ? "• " : ""}${relativeAge(item.at, now)}`}
                active={active}
                onOpen={openRow}
              />
            )
          })}
          {hiddenBelow > 0 ? (
            <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
              {t("workspace.inbox.more", { count: String(hiddenBelow) })}
            </text>
          ) : null}
        </box>
      )}
      <box flexDirection="row" flexShrink={0} gap={2} paddingTop={1}>
        <text fg={theme.textMuted} wrapMode="none">
          {t(selectedItem?.state === "turn_complete" ? "workspace.inbox.reviewHint" : "workspace.inbox.openHint")}
        </text>
        <text
          fg={theme.textMuted}
          attributes={isDismissible(selected()) ? undefined : TextAttributes.DIM}
          wrapMode="none"
        >
          {t("workspace.inbox.clearHint")}
        </text>
        <text fg={theme.textMuted} attributes={isDismissible(current) ? undefined : TextAttributes.DIM} wrapMode="none">
          {t(selectedItem?.later ? "workspace.inbox.restoreHint" : "workspace.inbox.laterHint")}
        </text>
        <text
          fg={theme.textMuted}
          attributes={
            rows.some((row) => row.kind === "attention" && !row.item.later && isDismissible(row))
              ? undefined
              : TextAttributes.DIM
          }
          wrapMode="none"
        >
          {t("workspace.inbox.clearAllHint")}
        </text>
      </box>
    </box>
  )
}

export type AttentionInboxDialogProps = {
  orchestrator: RemoteOrchestrator
  selectedId?: string | null
  onOpen: (item: AttentionInboxItem, available: boolean) => void
  onOpenTask: (taskId: string, tabId: string | null) => void
  onDelete: (item: AttentionInboxItem) => void
  onLater?: (item: AttentionInboxItem) => void
}

export function AttentionInboxDialog(props: AttentionInboxDialogProps) {
  const dialog = useDialog()
  const kv = useKV()
  const items = useAccessor(props.orchestrator.attentionInboxSignal())
  const tasks = useAccessor(props.orchestrator.tasksSignal())
  const engineStates = useAccessor(props.orchestrator.engineStateSignal())
  const worktreeChanges = useAccessor(props.orchestrator.worktreeChangesSignal())
  return (
    <AttentionInboxPane
      items={items}
      tasks={tasks}
      kv={kv}
      selectedId={props.selectedId}
      engineStates={engineStates}
      worktreeChanges={worktreeChanges}
      onOpen={props.onOpen}
      onOpenTask={props.onOpenTask}
      onDelete={props.onDelete}
      onLater={props.onLater}
      onClose={() => dialog.clear()}
    />
  )
}

AttentionInboxDialog.show = (dialog: DialogContext, props: AttentionInboxDialogProps): void => {
  dialog.replace(() => <AttentionInboxDialog {...props} />)
  dialog.setSize("medium")
  dialog.setPlacement("upper-fifth")
}
