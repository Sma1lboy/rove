/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { routineEngineText } from "@sma1lboy/rove-core/automations/automation-engine-core.ts"
import { routineTriggerSubtitle } from "@sma1lboy/rove-core/automations/automation-trigger-core.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import { projectLabel } from "@sma1lboy/rove-core/lib/pure/repo-label.ts"
import {
  type Automation,
  type AutomationRunStatus,
  automationRunNeedsAttention,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { type ReactNode, useEffect, useState } from "react"
import { clampCursor } from "../../tui/component/new-task-dialog/state"
import { useTheme } from "../context/theme"
import { useT } from "../i18n"
import { pageCloseBindings, useBindings } from "../lib/keymap"
import { dividerRule } from "../lib/rule-divider"
import { useCursorFollow } from "../lib/use-cursor-follow"
import { useTerminalSize } from "../lib/use-terminal-size"
import { SidebarSearchInput } from "../panes/sidebar/chrome"
import { useTreeSearch } from "../panes/sidebar/use-tree-search"
import { FRAME } from "../ui/frame"
import { resolveRowSelectionChrome } from "../ui/row-selection-chrome"
import { AutomationsDetail } from "./automations-detail"
import { formatWhen } from "./automations-format"
import { runGlyph, runToneColor } from "./automations-runs"
import { useAutomationActions, useAutomationRuns, useAutomationsList } from "./use-automations-page"

export function routineMatches(query: string, fields: readonly (string | undefined)[]): boolean {
  const words = query.trim().split(/\s+/).filter(Boolean)
  return words.every((word) => fields.some((field) => field !== undefined && fuzzyMatch(word, field)))
}

const FRAMED_ROWS_MIN = 30
const FRAMED_COLS_MIN = 100

function AutomationRowCard(props: {
  automation: Automation
  project: string
  isCursor: boolean
  lastRun: AutomationRunStatus | undefined
  engineShort: string | undefined
  now: number
  width: number
  compact: boolean
  rowRef: ReturnType<typeof useCursorFollow<number>>["rowRef"]
  index: number
}) {
  const { theme } = useTheme()
  const t = useT()
  const { automation, isCursor, lastRun } = props
  const meta = [props.project, routineTriggerSubtitle(automation), props.engineShort].filter(Boolean).join(" · ")
  const status = (
    <>
      {automation.enabled ? null : (
        <text fg={theme.warning} wrapMode="none" flexShrink={0}>
          {`${t("automations.paused")} ·`}
        </text>
      )}
      <text fg={theme.textMuted} wrapMode="none" flexShrink={0}>
        {automation.nextRunAt ? formatWhen(automation.nextRunAt, props.now) : t("automations.eventModeBadge")}
      </text>
      <text fg={lastRun ? runToneColor(lastRun, theme) : theme.textMuted} wrapMode="none" flexShrink={0} width={1}>
        {lastRun ? runGlyph(lastRun) : " "}
      </text>
    </>
  )
  if (props.compact) {
    const chrome = resolveRowSelectionChrome(theme, { cursor: isCursor })
    return (
      <box
        ref={props.rowRef(props.index)}
        flexDirection="row"
        flexShrink={0}
        gap={1}
        backgroundColor={chrome.backgroundColor}
      >
        <text fg={chrome.markerColor} flexShrink={0}>
          {`${chrome.marker}\n${chrome.marker}`}
        </text>
        <box flexGrow={1} flexShrink={1} flexBasis={0}>
          <box flexDirection="row" gap={1}>
            <text
              fg={automation.enabled ? theme.text : theme.textMuted}
              attributes={isCursor ? TextAttributes.BOLD : undefined}
              wrapMode="none"
              truncate
              flexGrow={1}
              flexShrink={1}
            >
              {automation.name}
            </text>
            {status}
          </box>
          <text fg={theme.textMuted} wrapMode="none" truncate>
            {meta}
          </text>
        </box>
      </box>
    )
  }
  return (
    <box
      ref={props.rowRef(props.index)}
      flexDirection="row"
      flexShrink={0}
      {...FRAME}
      borderColor={isCursor ? theme.borderActive : theme.borderSubtle}
      paddingLeft={1}
      paddingRight={1}
      gap={1}
      {...(isCursor ? { backgroundColor: theme.backgroundElement } : {})}
    >
      <text
        fg={automation.enabled ? theme.text : theme.textMuted}
        attributes={isCursor ? TextAttributes.BOLD : undefined}
        wrapMode="none"
        truncate
        flexShrink={1}
      >
        {automation.name}
      </text>
      <text fg={theme.borderSubtle} wrapMode="none" flexBasis={0} flexGrow={1} flexShrink={1}>
        {dividerRule(props.width)}
      </text>
      <text fg={theme.textMuted} wrapMode="none" truncate flexShrink={1}>
        {meta}
      </text>
      {status}
    </box>
  )
}

export function AutomationsPage(props: {
  orchestrator: RemoteOrchestrator | null
  onClose: () => void
  focused?: boolean
  onOpenTask?: (taskId: string) => void
  focusRepo?: string
}): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const dims = useTerminalSize()
  const compact = dims.height < FRAMED_ROWS_MIN || dims.width < FRAMED_COLS_MIN

  const [reloadTick, setReloadTick] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const refetch = (): void => setReloadTick((tick) => tick + 1)
  const { automations, keepsDaemonAlive, lastRunStatus, lastFailure, loadError } = useAutomationsList(
    props.orchestrator,
    reloadTick,
  )

  const all = automations ?? []
  const repos = all.flatMap((a) => a.repo ?? [])
  const projectOf = (a: Automation) => (a.repo ? projectLabel(a.repo, repos) : t("automations.noProject"))
  const needAttention = all.filter((a) => {
    const status = lastRunStatus[a.id]
    return status !== undefined && automationRunNeedsAttention(status)
  }).length
  const engineOf = (automation: Automation) =>
    routineEngineText(automation, engineDisplayName, t("automations.engineDefault"))
  const search = useTreeSearch({ focused: props.focused !== false })
  const [kept, setKept] = useState("")
  const query = search.active ? search.query : kept
  const rows = query.trim()
    ? all.filter((a) => routineMatches(query, [a.name, projectOf(a), routineTriggerSubtitle(a), engineOf(a)?.short]))
    : all
  const [cursor, setCursor] = useState(0)
  useEffect(() => {
    setCursor((c) => clampCursor(c, rows.length))
  }, [rows.length])
  // biome-ignore lint/correctness/useExhaustiveDependencies: query is a TRIGGER — a new filter starts at its first match.
  useEffect(() => {
    setCursor(0)
  }, [query])

  const selected = rows[cursor]
  const follow = useCursorFollow(cursor)
  const { runs, runsError } = useAutomationRuns(props.orchestrator, selected, reloadTick)

  // biome-ignore lint/correctness/useExhaustiveDependencies: the id is a TRIGGER — the body clears state rather than reading it.
  useEffect(() => {
    setNotice(null)
  }, [selected?.id])

  const { busyId, toggleEnabled, runNow, createAutomation, requestDelete } = useAutomationActions({
    orchestrator: props.orchestrator,
    selected,
    focusRepo: props.focusRepo,
    refetch,
    setNotice,
  })

  useBindings(() => ({
    enabled: props.focused !== false && search.active,
    bindings: [
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, rows.length)) },
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, rows.length)) },
      {
        key: "return",
        cmd: () => {
          setKept(search.query.trim())
          search.exit()
        },
      },
      {
        key: "escape",
        cmd: () => {
          setKept("")
          search.exit()
        },
      },
    ],
  }))

  useBindings(() => ({
    enabled: props.focused !== false && !search.active,
    bindings: [
      ...(kept ? [{ key: "escape", cmd: () => setKept("") }] : []),
      ...pageCloseBindings(props.onClose),
      { key: "/", cmd: () => search.enter() },
      { key: "j", cmd: () => setCursor((c) => clampCursor(c + 1, rows.length)) },
      { key: "down", cmd: () => setCursor((c) => clampCursor(c + 1, rows.length)) },
      { key: "k", cmd: () => setCursor((c) => clampCursor(c - 1, rows.length)) },
      { key: "up", cmd: () => setCursor((c) => clampCursor(c - 1, rows.length)) },
      { key: "n", cmd: () => void createAutomation() },
      { key: "r", cmd: () => refetch() },
      { key: "e", cmd: () => void toggleEnabled() },
      { key: "s", cmd: () => void runNow() },
      { key: "d", cmd: () => void requestDelete() },
      {
        key: "return",
        cmd: () => {
          const taskId = runs[0]?.taskId
          if (taskId) props.onOpenTask?.(taskId)
          else if (runs.length > 0) setNotice(t("automations.latestRunNoTask"))
        },
      },
    ],
  }))

  const now = Date.now()
  const selectedEngine = selected ? engineOf(selected) : null

  return (
    <box flexDirection="column" flexGrow={1} paddingTop={1} paddingLeft={1} paddingRight={1}>
      <box flexDirection="row" gap={1} flexShrink={0}>
        <text attributes={TextAttributes.BOLD} fg={theme.text} wrapMode="none" flexShrink={0}>
          {t("automations.title")}
        </text>
        <text fg={theme.borderSubtle} wrapMode="none" flexBasis={0} flexGrow={1} flexShrink={1}>
          {dividerRule(dims.width)}
        </text>
        {needAttention > 0 ? (
          <text fg={theme.error} wrapMode="none" flexShrink={0}>
            {t(needAttention === 1 ? "automations.needAttentionOne" : "automations.needAttention", {
              count: String(needAttention),
              total: String(all.length),
            })}
          </text>
        ) : null}
        {automations === null ? null : (
          <text fg={keepsDaemonAlive ? theme.success : theme.textMuted} wrapMode="none" flexShrink={0}>
            {keepsDaemonAlive ? t("automations.holdingDaemon") : t("automations.notHolding")}
          </text>
        )}
      </box>

      {search.active || kept ? (
        <box marginTop={1} flexShrink={0}>
          <SidebarSearchInput
            query={query}
            matchCount={rows.length}
            totalCount={all.length}
            placeholder={t("automations.filterPlaceholder")}
            typing={search.active}
          />
        </box>
      ) : null}

      {automations === null ? (
        <box paddingTop={1}>
          <text fg={loadError === null ? theme.textMuted : theme.error} wrapMode="word">
            {loadError === null ? t("common.loading") : t("automations.loadFailed", { message: loadError })}
          </text>
        </box>
      ) : all.length > 0 && rows.length === 0 ? (
        <text fg={theme.textMuted}>{t("automations.noMatch", { query: query.trim() })}</text>
      ) : rows.length === 0 ? (
        <box flexDirection="column" paddingTop={1} gap={1}>
          <text fg={theme.textMuted}>{t("automations.empty")}</text>
          <text fg={theme.text}>{t("automations.emptyHint")}</text>
        </box>
      ) : (
        <scrollbox
          ref={follow.scrollRef}
          flexGrow={1}
          flexShrink={1}
          flexBasis={0}
          marginTop={search.active || kept ? 0 : 1}
          verticalScrollbarOptions={{ trackOptions: { foregroundColor: "transparent" } }}
        >
          {rows.map((automation, index) => (
            <AutomationRowCard
              key={automation.id}
              automation={automation}
              project={projectOf(automation)}
              isCursor={index === cursor}
              lastRun={lastRunStatus[automation.id]}
              engineShort={engineOf(automation)?.short}
              now={now}
              width={dims.width}
              compact={compact}
              rowRef={follow.rowRef}
              index={index}
            />
          ))}
        </scrollbox>
      )}

      <AutomationsDetail
        compact={compact}
        selected={selected}
        runs={runs}
        runsError={runsError}
        busy={Boolean(selected && busyId === selected.id)}
        engineFull={selectedEngine?.full ?? null}
        targetTitle={
          selected?.target
            ? props.orchestrator?.listTasks().find((task) => task.id === selected.target?.taskId)?.title
            : undefined
        }
        lastFailure={selected ? lastFailure[selected.id] : undefined}
        now={now}
        onRunNow={() => void runNow()}
        onOpenTask={props.onOpenTask}
      />

      {notice ? <text fg={theme.textMuted}>{notice}</text> : null}
    </box>
  )
}
