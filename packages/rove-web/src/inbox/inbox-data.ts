import { INBOX_SECTIONS, inboxSection } from "@sma1lboy/rove-client/lib/inbox.ts"
import { useEffect, useState } from "react"
import type { AttentionRow, GateRow, TaskRow } from "rove-bridge/protocol"
import { botOwners } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import { useEveryRow } from "../lib/every-row.ts"
import type { AppModel, Visit } from "../model.ts"
import { projectName } from "../rail/rail.ts"
import { enterWorkspace } from "../shell/layout.ts"
import { scheduleWorkspaceFocus } from "../shell/pane-focus.ts"
import { useStore } from "../store.ts"
import { type MenuItem, closeDialogWithoutRestore, page } from "../ui.ts"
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

function identityOf(
  task: TaskRow | undefined,
  fallback: string,
  bot?: TaskRow,
): Pick<Card, "project" | "label" | "bot" | "task"> {
  if (!task) return { project: "", label: fallback }
  const project = bot && bot !== task ? bot.label : projectName(task)
  return { project, label: task.label, bot, task }
}

function buildAttentionCards(
  payload: ReturnType<AppModel["tasks"]["get"]>,
  tabs: ReturnType<AppModel["tabs"]["get"]>,
  tasks: ReadonlyMap<string, TaskRow>,
  owners: ReadonlyMap<string, TaskRow>,
  botId: string | undefined,
): Card[] {
  const shownGroups = new Set<string>()
  const tabTitle = (taskId: string | null, tabId: string | null) =>
    (taskId && tabId && tabs[taskId]?.find((tab) => tab.id === tabId)?.title) || ""
  const gateOf = (row: AttentionRow) => (row.gateId ? payload?.gates?.find((g) => g.id === row.gateId) : undefined)
  return sortAttention(availableAttention(payload, tabs), payload?.tasks.map((task) => task.id) ?? []).flatMap(
    (row) => {
      const task = row.taskId ? tasks.get(row.taskId) : undefined
      const bot = row.taskId ? owners.get(row.taskId) : undefined
      if (botId && bot?.id !== botId) return []
      const group = gateOf(row)?.group
      if (group && shownGroups.has(group)) return []
      if (group) shownGroups.add(group)
      return {
        key: group
          ? `a:gates:${group}`
          : `a:${row.episodeKey ?? row.gateId ?? row.deliveryId ?? row.automationId ?? row.taskId}:${row.at}`,
        section: "attention",
        taskId: row.taskId,
        tabId: row.tabId,
        ...identityOf(task, row.label ?? row.taskId ?? "", bot),
        subtitle: gateOf(row)?.question || tabTitle(row.taskId, row.tabId) || task?.branch || "",
        at: row.at,
        attention: row,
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
      ...identityOf(tasks.get(v.taskId), v.taskId, owners.get(v.taskId)),
      subtitle: tabTitle(v.taskId, v.tabId) || tasks.get(v.taskId)?.branch || "",
      at: v.at,
    }))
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
  const tabId = card.tabId ?? gate?.tabId ?? null
  const peekable =
    !!row &&
    !!task &&
    !task.machine?.stale &&
    !isRoutineState(row.state) &&
    (!row.gateId || !!gate) &&
    (!!tabId || !!gate)
  if (!peekable) return null
  const atMenu = row?.state === "permission_needed" || (!!tabId && task?.tabStatus?.[tabId]?.kind === "needs-input")
  const mode: PeekMode = gate ? "gate" : row?.state === "dead" ? "readonly" : atMenu ? "menu" : "reply"
  const gates = gate?.group
    ? (gatesList ?? []).filter((g) => g.group === gate.group && g.status === "open")
    : gate && [gate]
  return { id: card.key, tabId, mode, ...(gates ? { gates } : {}) }
}

export function useInbox(model: AppModel, botId?: string, opts?: { readonly onNavigate?: () => void }) {
  const served = useStore(model.tasks)
  const rows = useEveryRow(model)
  const payload = served && { ...served, tasks: rows }
  const visits = useStore(model.visits)
  const tabs = useStore(model.tabs)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const tasks = new Map((payload?.tasks ?? []).map((task) => [task.id, task]))
  const owners = botOwners(payload?.tasks ?? [])
  const attention = buildAttentionCards(payload, tabs, tasks, owners, botId)
  const groups = INBOX_SECTIONS.map((section) => ({
    section,
    rows: attention.filter((c) => c.attention && inboxSection(c.attention) === section),
  })).filter((g) => g.rows.length)
  const recent = buildRecentCards(visits, tabs, tasks, owners, attention, botId)
  const cards = [...attention, ...recent]

  const [peeked, setPeeked] = useState<string | null>(null)
  const closePeek = () => setPeeked(null)
  const togglePeek = (card: Card) => {
    if (card.attention && peeked !== card.key) void updateEpisode(model, card.attention)
    setPeeked(peeked === card.key ? null : card.key)
  }
  const openTab = (card: Card) => {
    if (card.attention && isRoutineState(card.attention.state)) {
      opts?.onNavigate?.()
      return openRoutineEpisode(model, card.attention)
    }
    if (card.attention) void updateEpisode(model, card.attention)
    if (card.taskId && tasks.has(card.taskId)) {
      opts?.onNavigate?.()
      closeDialogWithoutRestore()
      page.set(null)
      model.select(card.taskId, card.tabId)
      enterWorkspace()
      scheduleWorkspaceFocus()
    }
  }
  const canHandle = (card: Card) =>
    !!card.attention && !card.attention.gateId && card.attention.state !== "decision_needed"
  const active = attention.filter((card) => canHandle(card) && !card.attention?.later)
  const ack = (card: Card) => card.attention && void updateEpisode(model, card.attention, "handle")
  const ackAll = () => active.forEach(ack)
  const laterLabel = (card: Card) => t(card.attention?.later ? "inbox.restore" : "inbox.later")
  const later = (card: Card) =>
    card.attention && void updateEpisode(model, card.attention, card.attention.later ? "restore" : "later")
  const peekOf = (card: Card): Peek | null => buildPeek(card, tasks, payload?.gates)
  const open = (card: Card) => (peekOf(card)?.gates ? togglePeek(card) : openTab(card))
  const menuOf = (card: Card): MenuItem[] => {
    const peek = peekOf(card)
    return [
      ...(peek ? [{ label: t("inbox.phone.reply"), run: () => togglePeek(card) }] : []),
      {
        label: t(card.attention?.state === "turn_complete" ? "inbox.jumpReview" : "inbox.phone.open"),
        run: () => openTab(card),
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
    active: active.length,
    recent,
    cards,
    now,
    open,
    openTab,
    peeked,
    closePeek,
    togglePeek,
    ack,
    ackAll,
    peekOf,
    menuOf,
  }
}
