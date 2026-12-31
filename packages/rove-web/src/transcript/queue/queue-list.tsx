import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { useCallback, useEffect, useRef, useState } from "react"
import type { QueueAuthor, TabStatus } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import type { EnginePins } from "../../engine-pick/engine-set.ts"
import { tellFailedSwitches } from "../../engine-pick/session-pick.ts"
import { t } from "../../i18n/index.ts"
import { everyVisible } from "../../lib/every-visible.ts"
import { requestErrorText } from "../../lib/request-error.ts"
import type { AppModel } from "../../model.ts"
import { useSelector, useStore } from "../../store.ts"
import { toast } from "../../ui.ts"
import { queuedIn, takeBack } from "../../unsent/take-back.ts"
import { quoteOf, splitRefs } from "../attachments.tsx"
import { liveKey } from "../headless-live.ts"
import { useNoticeLabel } from "../notice-label.ts"
import { edit } from "../outbox-store.ts"
import { type Unsent, outbox, queueRead } from "../outbox.tsx"
import { RefText } from "../refs/ref-text.tsx"
import { refsAsText } from "../refs/session-refs.ts"
import { clearAside, isPlaced } from "../rewind/set-aside.ts"
import { parseNotice } from "../transcript-data.ts"
import { attachmentRead } from "../transcript-image-store.ts"
import { ImageRef } from "../transcript-image.tsx"
import { backToComposer } from "../uploads/refs.ts"
import {
  clearSendingNow,
  hiddenQueued,
  hideQueued,
  markSendingNow,
  pruneSendingNow,
  sendingNow,
  unhideQueued,
} from "./hidden.ts"

const QUEUE_POLL_MS = 4_000

export interface QueueItem {
  readonly id: string
  readonly tabId: string
  readonly pending?: boolean
  readonly text: string
  readonly waits?: string
  readonly restart?: EnginePins
  readonly at?: number
  readonly lastError?: string
  readonly by?: QueueAuthor
}

const NAMED_WAITS = ["answer", "limit", "engine", "unsure", "aside", "quiet", "sending"]

const HELD_UP: Record<string, string> = {
  draft: "enginePick.queuedDraft",
  commands: "enginePick.queuedCommands",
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
    ? t(HELD_UP[waits] ?? "chatbar.queued")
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
        const all = (reply.items ?? []).filter((item) => item.tabId === tabId)
        tellFailedSwitches(model, taskId, all)
        const own = all.filter((item) => !item.restart || (item.waits ?? "") in HELD_UP)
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
  const cancel = async (id: string, edited?: Pick<QueueItem, "text" | "at">): Promise<boolean> => {
    const hide = edited === undefined
    if (hide) hideQueued(id)
    type Reply = { cancelled?: boolean; reason?: string }
    const asked = edited
      ? /* act-ok: 3 the edited row waits on the reply */
        takeBack<Reply>(model, "queue.cancel", { id, taskId }, queuedIn(taskId, tabId, edited))
      : /* act-ok: 1 queued row leaves at once */
        model.client.request<Reply>("queue.cancel", { id, taskId })
    const reply = await asked.catch((e) => {
      toast(requestErrorText(e), "error")
      return null
    })
    if (reply === null) {
      if (hide) {
        unhideQueued(id)
        await refresh()
      } else void refresh()
      return false
    }
    if (reply.cancelled === true || reply.reason === "not-found") {
      if (reply.reason === "not-found" && !hide) toast(t("chatbar.queueGone"), "error")
      hideQueued(id)
      revision.current++
      setQueue((now) => ({ ...now, items: now.items.filter((item) => item.id !== id) }))
      edit(key, (all) => all.filter((item) => item.queueId !== id))
      if (hide) {
        await refresh()
        unhideQueued(id)
      } else void refresh().finally(() => unhideQueued(id))
      return reply.cancelled === true
    }
    if (hide) unhideQueued(id)
    toast(t(reply.reason === "sending" ? "chatbar.queuePasting" : "chatbar.queueGone"), "error")
    if (hide) await refresh()
    else void refresh()
    return false
  }
  const send = async (id: string) => {
    markSendingNow(id)
    const reply = await model.client
      /* act-ok: 3 send-now waits on the reply */
      .request<{ sending?: boolean; reason?: string }>("queue.send", { id, taskId })
      .catch((e) => {
        toast(requestErrorText(e), "error")
        return null
      })
    if (reply === null) {
      clearSendingNow(id)
      await refresh()
      return
    }
    if (reply.sending === false) {
      clearSendingNow(id)
      toast(t(reply.reason === "not-found" ? "chatbar.queueGone" : "chatbar.queueStillWaits"), "error")
    }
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
  const own = items.filter(
    (item) =>
      item.tabId === tabId &&
      !item.restart &&
      !item.by &&
      item.waits !== "unsure" &&
      item.waits !== "aside" &&
      !RELAYED.test(item.text),
  )
  for (const { id, text, at } of own.reverse()) {
    const words = queuedIn(taskId, tabId, { text, at })
    /* act-ok: 1 queued row leaves at once */
    const reply = await takeBack<{ cancelled?: boolean }>(model, "queue.cancel", { id, taskId }, words).catch(
      () => null,
    )
    if (reply?.cancelled) backToComposer(model, taskId, tabId, [{ text }])
  }
}

function QueuedImages({ model, taskId, item }: { model: AppModel; taskId: string; item?: QueueItem }) {
  const images = item && !item.restart ? splitRefs(item).files.filter((file) => file.kind === "image") : []
  return images
    .slice(0, 3)
    .map(({ path }) => <ImageRef key={path} model={model} path={path} read={attachmentRead(path, taskId)} tiny />)
}

export function QueueList(props: {
  model: AppModel
  taskId: string
  items: readonly QueueItem[]
  unread: boolean
  onEdit: (item: QueueItem) => unknown
  onRemove: (item: QueueItem) => void
  onNow: (item: QueueItem) => void
}) {
  const label = useNoticeLabel()
  const hidden = useStore(hiddenQueued)
  const sending = useStore(sendingNow)
  const [editing, setEditing] = useState<string | null>(null)
  const shownIds = useRef<ReadonlySet<string>>(new Set())
  const present = props.items.map((item) => item.id).join("\n")
  useEffect(() => {
    const now = new Set(present === "" ? [] : present.split("\n"))
    const gone = [...shownIds.current].filter((id) => !now.has(id))
    if (gone.length > 0) pruneSendingNow(gone)
    shownIds.current = now
  }, [present])
  const startEdit = (item: QueueItem) => {
    if (editing !== null) return
    const full = props.items.find((one) => one.id === item.id) ?? item
    setEditing(item.id)
    void Promise.resolve(props.onEdit(full)).finally(() => setEditing(null))
  }
  const rows = props.items
    .filter((item) => !hidden.has(item.id))
    .map((item) => (sending.has(item.id) ? { ...item, waits: "sending" } : item))
  const sent = new Map(props.items.map((item) => [item.id, item.restart ? null : parseNotice(item.text)]))
  const from = (item: QueueItem) => sent.get(item.id) ?? null
  return (
    <>
      {props.unread && (
        <output className="block px-3 py-1 font-sans text-meta text-warning">{t("chatbar.queueUnread")}</output>
      )}
      <QueueRows
        items={rows.map((item) => ({
          ...item,
          text: item.restart ? restartText(item.restart) : (from(item)?.summary ?? refsAsText(quoteOf(item))),
        }))}
        name={t("chatbar.queued")}
        tag={(item) => {
          const full = props.items.find((one) => one.id === item.id)
          const notice = from(item)
          const unsure = item.waits === "unsure"
          const said = unsure || item.waits === "quiet"
          if (full?.by) {
            return {
              label: [full.by.name, waitText(item)].filter(Boolean).join(" · "),
              plain: false,
              warn: unsure,
            }
          }
          return {
            label: notice ? [label(notice), said && waitText(item)].filter(Boolean).join(" · ") : waitText(item),
            plain: !notice && !item.restart && !NAMED_WAITS.includes(item.waits ?? ""),
            warn: unsure,
          }
        }}
        before={({ id }) => (
          <QueuedImages model={props.model} taskId={props.taskId} item={props.items.find((one) => one.id === id)} />
        )}
        show={({ id }) => {
          const item = props.items.find((one) => one.id === id)
          return !item || item.restart || from(item) ? undefined : <RefText model={props.model} text={quoteOf(item)} />
        }}
        fixed={(item) => item.pending || (item.waits !== "unsure" && from(item) !== null)}
        canEdit={(item) => {
          const full = props.items.find((one) => one.id === item.id)
          return !item.restart && !full?.by
        }}
        busy={(item) => (editing === item.id ? "edit" : null)}
        onEdit={(item) => startEdit(item)}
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
