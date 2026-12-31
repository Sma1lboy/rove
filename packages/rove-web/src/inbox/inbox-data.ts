import { INBOX_SECTIONS, inboxSection } from "@sma1lboy/rove-client/lib/inbox.ts"
import { isDerivedBranch } from "@sma1lboy/rove-core/orchestrator/branch-style.ts"
import { isPlaceholderDerivedBranch } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { useEffect, useRef, useState } from "react"
import type { AttentionRow, GateRow, TaskRow } from "rove-bridge/protocol"
import { botOwners } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { useEveryRow } from "../lib/every-row.ts"
import type { AppModel, Visit } from "../model.ts"
import { openedByPage } from "../panels/panel-layout.ts"
import { openDiff } from "../panels/panel-state.ts"
import { projectNamer } from "../rail/project-namer.ts"
import { workToReview } from "../review/pr-strip.ts"
import { enterWorkspace, isNarrow } from "../shell/layout.ts"
import { scheduleWorkspaceFocus } from "../shell/pane-focus.ts"
import { selectPane } from "../split/split-actions.tsx"
import { tabAtMenu } from "../split/tab-at-menu.ts"
import { useStore } from "../store.ts"
import { type MenuItem, closeDialogWithoutRestore, page, toast } from "../ui.ts"
import { useSkippedGates } from "./gates/gate-skip.ts"
import { openRoutineEpisode, updateEpisode } from "./inbox-open.ts"
import type { PeekMode } from "./inbox-peek.tsx"
import { availableAttention, isRoutineState, sortAttention } from "./inbox.ts"

export interface Card {
  readonly key: string
  readonly section: "attention" | "recent"
  readonly taskId: string | null
  readonly tabId: string | null
  readonly project: string
  readonly label: string
  readonly subtitle: string
  readonly at: number
  readonly attention?: AttentionRow
  readonly owed?: GateRow
  readonly bot?: TaskRow
  readonly task?: TaskRow
}

export interface Peek {
  readonly id: string
  readonly tabId: string | null
  readonly mode: PeekMode
  readonly gates?: readonly GateRow[]
}

const RECENT_MAX = 6

export const PEEK_LABEL: Readonly<Record<PeekMode, string>> = {
  reply: "inbox.phone.reply",
  gate: "inbox.gateAnswer",
  owed: "inbox.showOutput",
  menu: "inbox.gateAnswer",
  readonly: "inbox.showOutput",
}

function identityOf(
  task: TaskRow | undefined,
  fallback: string,
  bot: TaskRow | undefined,
  nameOf: (task: TaskRow) => string,
): Pick<Card, "project" | "label" | "bot" | "task"> {
  if (!task) return { project: "", label: fallback }
  const project = bot && bot !== task ? bot.label : nameOf(task)
  return { project, label: task.label, bot, task }
}

function chosenBranch(task: TaskRow | undefined): string {
  if (!task?.branch || isPlaceholderDerivedBranch(task.branch, task.id)) return ""
  return isDerivedBranch(task.branch, task.title || task.label, task.id) ? "" : task.branch
}

function buildAttentionCards(
  payload: ReturnType<AppModel["tasks"]["get"]>,
  tabs: ReturnType<AppModel["tabs"]["get"]>,
  tasks: ReadonlyMap<string, TaskRow>,
  owners: ReadonlyMap<string, TaskRow>,
  botId: string | undefined,
): Card[] {
  const nameOf = projectNamer([...tasks.values()])
  const shownGroups = new Set<string>()
  const tabTitle = (taskId: string | null, tabId: string | null) =>
    (taskId && tabId && tabs[taskId]?.find((tab) => tab.id === tabId)?.title) || ""
  const gateOf = (row: AttentionRow) => (row.gateId ? payload?.gates?.find((g) => g.id === row.gateId) : undefined)
  return sortAttention(availableAttention(payload, tabs), payload?.tasks.map((task) => task.id) ?? []).flatMap(
    (row) => {
      const task = row.taskId ? tasks.get(row.taskId) : undefined
      const bot = row.taskId ? owners.get(row.taskId) : undefined
      if (botId && bot?.id !== botId) return []
      const gate = gateOf(row)
      const owed = gate?.status === "answered" ? gate : undefined
      const group = owed ? undefined : gate?.group
      if (group && shownGroups.has(group)) return []
      if (group) shownGroups.add(group)
      return {
        key: group
          ? `a:gates:${group}`
          : `a:${row.episodeKey ?? row.gateId ?? row.deliveryId ?? row.automationId ?? `${row.taskId}:${row.tabId}`}`,
        section: "attention",
        taskId: row.taskId,
        tabId: row.tabId,
        ...identityOf(task, row.label ?? row.taskId ?? "", bot, nameOf),
        subtitle: gate?.question || tabTitle(row.taskId, row.tabId) || chosenBranch(task),
        at: row.at,
        attention: row,
        owed,
      }
    },
  )
}

function buildRecentCards(
  visits: readonly Visit[],
  tabs: ReturnType<AppModel["tabs"]["get"]>,
  tasks: ReadonlyMap<string, TaskRow>,
  owners: ReadonlyMap<string, TaskRow>,
  attention: readonly Card[],
  botId: string | undefined,
): Card[] {
  if (botId) return []
  const nameOf = projectNamer([...tasks.values()])
  const pending = (v: Visit) =>
    attention.some((c) => c.taskId === v.taskId && (!c.tabId || !v.tabId || c.tabId === v.tabId))
  const tabTitle = (taskId: string | null, tabId: string | null) =>
    (taskId && tabId && tabs[taskId]?.find((tab) => tab.id === tabId)?.title) || ""
  return visits
    .filter(
      (v: Visit) =>
        tasks.has(v.taskId) && !pending(v) && (!v.tabId || tabs[v.taskId]?.some((tab) => tab.id === v.tabId) !== false),
    )
    .slice(0, RECENT_MAX)
    .map((v) => ({
      key: `r:${v.taskId}:${v.tabId}`,
      section: "recent",
      taskId: v.taskId,
      tabId: v.tabId,
      ...identityOf(tasks.get(v.taskId), v.taskId, owners.get(v.taskId), nameOf),
      subtitle: tabTitle(v.taskId, v.tabId) || chosenBranch(tasks.get(v.taskId)),
      at: v.at,
    }))
}

export function opensChanges(
  card: Pick<Card, "taskId" | "tabId" | "attention">,
  rows: readonly TaskRow[],
  from: { readonly narrow: boolean; readonly menu: boolean },
): boolean {
  if (from.narrow && !from.menu) return false
  const { attention } = card
  const task = rows.find((row) => row.id === card.taskId)
  if (!task || attention?.state !== "turn_complete" || attention.gateId) return false
  const asking = Object.values(task.tabStatus ?? {}).some((tab) => tab?.kind === "needs-input")
  return !asking && task.rowStatus?.kind !== "needs-input" && workToReview(task, rows)
}

export function cursorAt(
  cards: readonly Pick<Card, "key">[],
  cursor: { readonly key: string; readonly at: number } | null,
): number {
  const at = cards.findIndex((card) => card.key === cursor?.key)
  return at >= 0 ? at : Math.max(0, Math.min(cursor?.at ?? 0, cards.length - 1))
}

export function withOpenReply(
  live: readonly Card[],
  open: { readonly card: Card; readonly at: number } | null,
  tasks: ReadonlyMap<string, unknown>,
): readonly Card[] {
  if (!open || !tasks.has(open.card.taskId ?? "")) return live
  return [...live.slice(0, open.at), open.card, ...live.slice(open.at)]
}

function buildPeek(
  card: Card,
  tasks: ReadonlyMap<string, TaskRow>,
  gatesList: readonly GateRow[] | undefined,
): Peek | null {
  const row = card.attention
  const task = card.taskId ? tasks.get(card.taskId) : undefined
  const found = row?.gateId ? gatesList?.find((g) => g.id === row.gateId) : undefined
  const gate = found?.status === "open" ? found : undefined
  const owed = found?.status === "answered" ? found : undefined
  const tabId = card.tabId ?? found?.tabId ?? null
  const peekable =
    !!row &&
    !!task &&
    !task.machine?.stale &&
    !row.pane &&
    !isRoutineState(row.state) &&
    (!row.gateId || !!found) &&
    (!!tabId || !!found)
  if (!peekable) return null
  const atMenu = row?.state === "permission_needed" || tabAtMenu(task, tabId)
  const mode: PeekMode = gate ? "gate" : owed ? "owed" : row?.state === "dead" ? "readonly" : atMenu ? "menu" : "reply"
  const gates = gate?.group
    ? (gatesList ?? []).filter((g) => g.group === gate.group && g.status === "open")
    : found && [found]
  return { id: card.key, tabId, mode, ...(gates ? { gates } : {}) }
}

export function useInbox(model: AppModel, botId?: string, opts?: { readonly onNavigate?: () => void }) {
  const served = useStore(model.tasks)
  const rows = useEveryRow(model)
  const skipped = useSkippedGates()
  const payload = served && {
    ...served,
    tasks: rows,
    attention: served.attention.filter((row) => !row.gateId || !skipped.has(row.gateId)),
  }
  const visits = useStore(model.visits)
  const tabs = useStore(model.tabs)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const tasks = new Map((payload?.tasks ?? []).map((task) => [task.id, task]))
  const owners = botOwners(payload?.tasks ?? [])
  const [peeked, setPeeked] = useState<string | null>(null)
  const replying = useRef<{ readonly card: Card; readonly at: number } | null>(null)
  const live = buildAttentionCards(payload, tabs, tasks, owners, botId)
  const at = live.findIndex((card) => card.key === peeked)
  const shown = live[at]
  if (peeked === null) replying.current = null
  else if (shown)
    replying.current = buildPeek(shown, tasks, payload?.gates)?.mode === "reply" ? { card: shown, at } : null
  const attention = shown ? live : withOpenReply(live, replying.current, tasks)
  const groups = INBOX_SECTIONS.map((section) => ({
    section,
    rows: attention.filter((c) => c.attention && inboxSection(c.attention) === section),
  })).filter((g) => g.rows.length)
  const recent = buildRecentCards(visits, tabs, tasks, owners, attention, botId)
  const cards = [...attention, ...recent]

  const closePeek = () => setPeeked(null)
  const closePeekOf = (card: Card) => setPeeked((now) => (now === card.key ? null : now))
  const togglePeek = (card: Card) => {
    if (card.attention && peeked !== card.key) void updateEpisode(model, card.attention)
    setPeeked(peeked === card.key ? null : card.key)
  }
  const openTab = (card: Card, menu = false) => {
    if (card.attention && isRoutineState(card.attention.state)) {
      opts?.onNavigate?.()
      return openRoutineEpisode(model, card.attention)
    }
    if (card.attention) void updateEpisode(model, card.attention)
    if (card.taskId && tasks.has(card.taskId)) {
      opts?.onNavigate?.()
      closeDialogWithoutRestore()
      page.set(null)
      selectPane(model, card.taskId, card.tabId, card.attention?.pane)
      if (opensChanges(card, payload?.tasks ?? [], { narrow: isNarrow(), menu })) {
        openDiff({ taskId: card.taskId, path: ".", scope: "working" }, true)
        openedByPage()
      }
      enterWorkspace()
      scheduleWorkspaceFocus()
    }
  }
  const canHandle = (card: Card) =>
    !!card.attention && !card.attention.gateId && card.attention.state !== "decision_needed"
  const ack = (card: Card) => {
    closePeekOf(card)
    if (card.attention) void updateEpisode(model, card.attention, "handle")
  }
  const replied = (card: Card) => {
    if (canHandle(card) && !card.attention?.deliveryId) return ack(card)
    toast(t("inbox.replied", { name: card.label }), "success")
    closePeekOf(card)
  }
  const answerFirst = (card: Card) => {
    if (!card.attention) return
    if (peeked !== card.key && peekOf(card)) togglePeek(card)
    toast(t("inbox.answerFirst"))
  }
  const laterLabel = (card: Card) => t(card.attention?.later ? "inbox.restore" : "inbox.later")
  const later = (card: Card) =>
    card.attention && void updateEpisode(model, card.attention, card.attention.later ? "restore" : "later")
  const peekOf = (card: Card): Peek | null => buildPeek(card, tasks, payload?.gates)
  const open = (card: Card) => (peekOf(card)?.gates ? togglePeek(card) : openTab(card))
  const menuOf = (card: Card): MenuItem[] => {
    const peek = peekOf(card)
    return [
      ...(peek ? [{ label: t(PEEK_LABEL[peek.mode]), run: () => togglePeek(card) }] : []),
      {
        label: t(card.attention?.state === "turn_complete" ? "inbox.jumpReview" : "inbox.phone.open"),
        run: () => openTab(card, true),
      },
      ...(canHandle(card)
        ? [
            { label: laterLabel(card), run: () => later(card) },
            { label: t("inbox.phone.ack"), run: () => ack(card) },
          ]
        : []),
    ]
  }
  return {
    filterBot: botId ? owners.get(botId) : undefined,
    attention,
    groups,
    canHandle,
    later,
    laterLabel,
    recent,
    cards,
    now,
    open,
    openTab,
    peeked,
    closePeek,
    togglePeek,
    ack,
    replied,
    answerFirst,
    peekOf,
    menuOf,
  }
}
