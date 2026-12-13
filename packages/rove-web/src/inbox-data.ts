import { INBOX_SECTIONS, inboxSection } from "@sma1lboy/rove-client/lib/inbox.ts"
import { useEffect, useState } from "react"
import type { AttentionRow, GateRow, TaskRow } from "rove-bridge/protocol"
import { botOwners } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { openRoutineEpisode, updateEpisode } from "./inbox-open.ts"
import type { PeekMode } from "./inbox-peek.tsx"
import { availableAttention, isRoutineState, sortAttention } from "./inbox.ts"
import type { AppModel, Visit } from "./model.ts"
import { projectName } from "./rail.ts"
import { useStore } from "./store.ts"
import { type MenuItem, closeDialog } from "./ui.ts"

export interface Card {
  readonly key: string
  readonly section: "attention" | "recent"
  readonly taskId: string | null
  readonly tabId: string | null
  readonly identity: string
  readonly project: string
  readonly label: string
  readonly subtitle: string
  readonly at: number
  readonly attention?: AttentionRow
  readonly bot?: TaskRow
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
): Pick<Card, "identity" | "project" | "label" | "bot"> {
  if (!task) return { identity: fallback, project: "", label: fallback }
  const project = bot && bot !== task ? bot.label : projectName(task)
  return { identity: `${project} › ${task.label}`, project, label: task.label, bot }
}

export function useInbox(model: AppModel, botId?: string) {
  const payload = useStore(model.tasks)
  const visits = useStore(model.visits)
  const tabs = useStore(model.tabs)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const tasks = new Map((payload?.tasks ?? []).map((task) => [task.id, task]))
  const owners = botOwners(payload?.tasks ?? [])
  const ownBot = (taskId: string | null) => (taskId ? owners.get(taskId) : undefined)
  const tabTitle = (taskId: string | null, tabId: string | null) =>
    (taskId && tabId && tabs[taskId]?.find((tab) => tab.id === tabId)?.title) || ""
  const gateOf = (row: AttentionRow) => (row.gateId ? payload?.gates?.find((g) => g.id === row.gateId) : undefined)
  const shownGroups = new Set<string>()
  const attention: Card[] = sortAttention(
    availableAttention(payload, tabs),
    payload?.tasks.map((task) => task.id) ?? [],
  ).flatMap((row) => {
    const task = row.taskId ? tasks.get(row.taskId) : undefined
    const bot = ownBot(row.taskId)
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
  })
  const groups = INBOX_SECTIONS.map((section) => ({
    section,
    rows: attention.filter((c) => c.attention && inboxSection(c.attention) === section),
  })).filter((g) => g.rows.length)
  const pending = (v: Visit) =>
    attention.some((c) => c.taskId === v.taskId && (!c.tabId || !v.tabId || c.tabId === v.tabId))
  const recent: Card[] = (botId ? [] : visits)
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
      ...identityOf(tasks.get(v.taskId), v.taskId, ownBot(v.taskId)),
      subtitle: tabTitle(v.taskId, v.tabId) || tasks.get(v.taskId)?.branch || "",
      at: v.at,
    }))
  const cards = [...attention, ...recent]

  const [peeked, setPeeked] = useState<string | null>(null)
  const togglePeek = (card: Card) => {
    if (card.attention && peeked !== card.key) void updateEpisode(model, card.attention)
    setPeeked(peeked === card.key ? null : card.key)
  }
  const openTab = (card: Card) => {
    if (card.attention && isRoutineState(card.attention.state)) return openRoutineEpisode(model, card.attention)
    if (card.attention) void updateEpisode(model, card.attention)
    if (card.taskId && tasks.has(card.taskId)) {
      model.select(card.taskId, card.tabId)
      closeDialog()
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
  const peekOf = (card: Card): Peek | null => {
    const row = card.attention
    const task = card.taskId ? tasks.get(card.taskId) : undefined
    const found = row ? gateOf(row) : undefined
    const gate = found?.status === "open" ? found : undefined
    const tabId = card.tabId ?? gate?.tabId ?? null
    const peekable =
      !!row && !!task && !task.machine && !isRoutineState(row.state) && (!row.gateId || !!gate) && (!!tabId || !!gate)
    if (!peekable) return null
    const atMenu = row?.state === "permission_needed" || (!!tabId && task?.tabStatus?.[tabId]?.kind === "needs-input")
    const mode: PeekMode = gate ? "gate" : row?.state === "dead" ? "readonly" : atMenu ? "menu" : "reply"
    const gates = gate?.group
      ? (payload?.gates ?? []).filter((g) => g.group === gate.group && g.status === "open")
      : gate && [gate]
    return { id: card.key, tabId, mode, ...(gates ? { gates } : {}) }
  }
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
    hasActive: active.length > 0,
    recent,
    cards,
    now,
    open,
    openTab,
    peeked,
    togglePeek,
    ack,
    ackAll,
    peekOf,
    menuOf,
  }
}
