import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useCallback, useEffect, useRef, useState } from "react"
import type { TabStatus } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import type { EnginePins } from "../../engine-pick/engine-set.ts"
import { t } from "../../i18n/index.ts"
import { everyVisible } from "../../lib/every-visible.ts"
import { requestErrorText } from "../../lib/request-error.ts"
import type { AppModel } from "../../model.ts"
import { useSelector } from "../../store.ts"
import { draftKey, getDraft, setDraft } from "../../terminal/composer/term-drafts.ts"
import { toast } from "../../ui.ts"
import { quoteOf } from "../attachments.tsx"
import { liveKey } from "../headless-live.ts"
import { useNoticeLabel } from "../notice-label.ts"
import { type Unsent, outbox, queueRead } from "../outbox.tsx"
import { clearAside, isPlaced } from "../rewind/set-aside.ts"
import { parseNotice } from "../transcript-data.ts"

const QUEUE_POLL_MS = 4_000

export interface QueueItem {
  readonly id: string
  readonly tabId: string
  readonly pending?: boolean
  readonly text: string
  readonly waits?: string
  readonly restart?: EnginePins
}

const NAMED_WAITS = ["answer", "limit", "engine", "unsure", "aside", "quiet", "sending"]

const RESTART_WAITS: Record<string, string> = {
  draft: "enginePick.queuedDraft",
  commands: "enginePick.queuedCommands",
  unsure: "enginePick.queuedFailed",
}

const restartText = ({ model, effort }: EnginePins): string =>
  t("enginePick.queuedText", {
    pick: [
      model === undefined ? "" : model || t("enginePick.queuedDefault"),
      effort === undefined
        ? ""
        : effort
          ? t("enginePick.queuedEffort", { effort })
          : t("enginePick.queuedDefaultEffort"),
    ]
      .filter(Boolean)
      .join(" · "),
  })

const waitText = ({ waits = "", restart }: QueueItem): string =>
  restart
    ? t(RESTART_WAITS[waits] ?? "enginePick.queued")
    : t(
        NAMED_WAITS.includes(waits)
          ? `chatbar.queued${waits.charAt(0).toUpperCase()}${waits.slice(1)}`
          : "chatbar.queued",
      )

export function useQueue(model: AppModel, taskId: string, tabId: string, status: TabStatus | undefined, asks: boolean) {
  const key = liveKey(taskId, tabId)
  const local = useSelector(outbox, (all) => all[key])
  const held = (local ?? []).filter((item) => item.hold && !item.failed)
  const waiting = held.some((item) => !item.queueId)
  const acknowledged = held.map((item) => item.queueId).join(",")
  const revision = useRef(0)
  const [missed, setMissed] = useState<unknown>(null)
  const unread = missed instanceof BridgeRequestError
  const [{ items, accepted }, setQueue] = useState<{ items: readonly QueueItem[]; accepted: readonly Unsent[] }>({
    items: [],
    accepted: [],
  })
  useEffect(() => queueRead(key, accepted), [key, accepted])
  const refresh = useCallback(async () => {
    const seen = outbox.get()[key] ?? []
    if (seen.some((item) => item.hold && !item.failed && !item.queueId)) return
    const request = ++revision.current
    await model.client.request<{ items?: readonly QueueItem[] }>("queue.list", { taskId }).then(
      (reply) => {
        if (request !== revision.current) return
        setMissed(null)
        const own = (reply.items ?? []).filter((item) => item.tabId === tabId)
        for (const item of own) if (isPlaced(taskId, item)) clearAside(model, taskId, item.id)
        setQueue({
          items: own,
          accepted: seen.filter((item) => item.queueId),
        })
      },
      (err) => {
        if (request === revision.current) setMissed(err)
      },
    )
  }, [model, taskId, tabId, key])
  const { kind, queue: stamp } = status ?? {}
  const shown = useRef(false)
  shown.current = items.length > 0 || missed !== null
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new status is the sign that a held prompt may have gone in
  useEffect(() => {
    if (stamp !== "" || shown.current) void refresh()
  }, [refresh, kind, stamp])
  useEffect(() => {
    if (acknowledged && !waiting) void refresh()
  }, [acknowledged, waiting, refresh])
  const watch = asks || (kind !== undefined && kind !== "idle" && kind !== "unseen")
  const holding = missed !== null || (stamp === undefined && (items.length > 0 || held.length > 0 || watch))
  useEffect(() => (holding ? everyVisible(QUEUE_POLL_MS, () => void refresh()) : undefined), [holding, refresh])
  const cancel = async (id: string): Promise<boolean> => {
    const reply = await model.client
      .request<{ cancelled?: boolean; reason?: string }>("queue.cancel", { id, taskId })
      .catch((e) => {
        toast(requestErrorText(e), "error")
        return null
      })
    if (reply && !reply.cancelled)
      toast(t(reply.reason === "not-found" ? "chatbar.queueGone" : "chatbar.queuePasting"), "error")
    await refresh()
    return reply?.cancelled === true
  }
  const send = async (id: string) => {
    const reply = await model.client
      .request<{ sending?: boolean; reason?: string }>("queue.send", { id, taskId })
      .catch((e) => {
        toast(requestErrorText(e), "error")
        return null
      })
    if (reply?.sending === false)
      toast(t(reply.reason === "not-found" ? "chatbar.queueGone" : "chatbar.queueStillWaits"), "error")
    await refresh()
  }
  const optimistic = held
    .filter((item) => !items.some((row) => row.id === item.queueId))
    .map((item) => ({ id: item.queueId ?? `pending-${item.id}`, tabId, text: item.text, pending: !item.queueId }))
  return { items: [...items.filter((item) => !isPlaced(taskId, item)), ...optimistic], unread, cancel, send, refresh }
}

const RELAYED = /^\s*\[rove /i

export async function reclaimQueued(model: AppModel, taskId: string, tabId: string): Promise<void> {
  const { items = [] } = await model.client.request<{ items?: readonly QueueItem[] }>("queue.list", { taskId })
  const box = draftKey(taskId, tabId)
  const own = items.filter(
    (item) =>
      item.tabId === tabId &&
      !item.restart &&
      item.waits !== "unsure" &&
      item.waits !== "aside" &&
      !RELAYED.test(item.text),
  )
  for (const { id, text } of own.reverse()) {
    const reply = await model.client.request<{ cancelled?: boolean }>("queue.cancel", { id, taskId }).catch(() => null)
    if (reply?.cancelled) setDraft(box, [text, getDraft(box)].filter(Boolean).join("\n"))
  }
}

export function QueueList(props: {
  items: readonly QueueItem[]
  unread: boolean
  onEdit: (item: QueueItem) => void
  onRemove: (item: QueueItem) => void
  onNow: (item: QueueItem) => void
}) {
  const label = useNoticeLabel()
  const sent = new Map(props.items.map((item) => [item.id, item.restart ? null : parseNotice(item.text)]))
  const from = (item: QueueItem) => sent.get(item.id) ?? null
  return (
    <>
      {props.unread && (
        <output className="block basis-full px-3 py-1 font-sans text-meta text-warning">
          {t("chatbar.queueUnread")}
        </output>
      )}
      <QueueRows
        items={props.items.map((item) => ({
          ...item,
          text: item.restart ? restartText(item.restart) : (from(item)?.summary ?? quoteOf(item)),
        }))}
        tag={(item) => {
          const notice = from(item)
          if (item.waits !== "unsure" && item.waits !== "quiet") return notice ? label(notice) : waitText(item)
          return (
            <span className={item.waits === "unsure" ? "text-warning" : ""}>
              {[notice && label(notice), waitText(item)].filter(Boolean).join(" · ")}
            </span>
          )
        }}
        fixed={(item) => item.pending || (item.waits !== "unsure" && from(item) !== null)}
        canEdit={(item) => !item.restart}
        onEdit={(item) => props.onEdit(props.items.find((one) => one.id === item.id) ?? item)}
        onRemove={props.onRemove}
        onNow={props.onNow}
        canNow={(item) => item.waits === "quiet"}
        nowLabel={t("chatbar.queueSendQuiet")}
        editLabel={t("chatbar.queueEdit")}
        removeLabel={t("chatbar.queueRemove")}
      />
    </>
  )
}
