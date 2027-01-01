import type { HeadlessFollowUp, HeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { useEffect, useMemo, useRef, useState } from "react"
import { flyFromComposer } from "../bots/bot-hello.tsx"
import { t } from "../i18n/index.ts"
import { useRow } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { canStartAgain, dropStart, editStart, startAgain } from "../new-session/start/start-session.ts"
import { starts } from "../new-session/start/starting.ts"
import { useSelector, useStore } from "../store.ts"
import { toast } from "../ui.ts"
import * as s from "../ui/chat/transcript.ts"
import { LeftActions, editLeft, removeLeft } from "../unsent/left-notice.tsx"
import { headlessLive, keptFollowUps, liveKey } from "./headless-live.ts"
import { MarkdownView } from "./markdown-view.tsx"
import {
  type Unsent,
  deliver,
  edit,
  landed,
  lost,
  markShown,
  notWritten,
  outbox,
  pending,
  sendError,
  since,
  tip,
  unanswered,
  waitsInRow,
} from "./outbox-store.ts"
import { cancelFollowUp, followUpKey, sendFollowUpNow } from "./queue/follow-ups.ts"
import { hiddenQueued, sendingNow } from "./queue/hidden.ts"
import { midTurn, sendNow } from "./queue/send-now.ts"
import { RefText } from "./refs/ref-text.tsx"
import { refsAsText } from "./refs/session-refs.ts"
import type { Entry } from "./transcript-data.ts"
import { attachmentRead } from "./transcript-image-store.ts"
import { ImageRef } from "./transcript-image.tsx"
import { FileThumbs } from "./transcript-via.tsx"
import { quoteOf, shortAsk, splitRefs } from "./uploads/refs.ts"

export {
  type SendReply,
  type Unsent,
  deliver,
  flies,
  keptOutbox,
  landed,
  outbox,
  queueRead,
  sendError,
  useWaking,
} from "./outbox-store.ts"

const STUCK_MS = 4000

export function attached(text: string): { text: string; images: string[]; files: string[] } {
  const said = splitRefs({ text })
  const paths = (image: boolean) =>
    said.files.filter((file) => (file.kind === "image") === image).map((file) => file.path)
  return { text: shortAsk(said.text), images: paths(true), files: paths(false) }
}

function Sent({ model, taskId, text }: { model: AppModel; taskId: string; text: string }) {
  const said = attached(text)
  return (
    <>
      {said.text !== "" && <MarkdownView source={said.text} />}
      {said.images.length > 0 && (
        <div className={s.CHAT_IMAGES}>
          {said.images.map((path) => (
            <ImageRef key={path} model={model} path={path} read={attachmentRead(path, taskId)} />
          ))}
        </div>
      )}
      {said.files.length > 0 && <FileThumbs paths={said.files} />}
    </>
  )
}

export const Sending = () => (
  <output className="text-subtle" aria-label={t("chatbar.sending")}>
    <Dots />
  </output>
)

export function OpeningWords({ model, taskId, text }: { model: AppModel; taskId: string; text: string }) {
  const error = useSelector(starts, (all) => all[taskId]?.error)
  useStore(model.tasks)
  markShown(text)
  return (
    <article className={s.chatTurnClass({ flash: false, role: "user" })} data-tp-part="unsent">
      <div className={s.chatBubble(error !== undefined)}>
        <Sent model={model} taskId={taskId} text={text} />
      </div>
      {error !== undefined && (
        <div className={s.CHAT_UNSENT} role="alert">
          <LeftActions
            item={{}}
            why={error}
            onAgain={canStartAgain(model, taskId) ? () => void startAgain(model, taskId) : undefined}
            onEdit={model.serves(taskId) ? undefined : () => editStart(model, taskId)}
            onRemove={() => dropStart(model, taskId)}
          />
        </div>
      )}
    </article>
  )
}

export function Outbox({
  model,
  taskId,
  tabId,
  entries,
  idle,
  dead,
  working,
  refresh,
  ask,
}: {
  model: AppModel
  taskId: string
  tabId: string
  entries: readonly Entry[]
  idle?: boolean
  dead?: boolean
  working?: boolean
  refresh?: () => Promise<void>
  ask?: string
}) {
  const key = liveKey(taskId, tabId)
  const all = useStore(outbox)[key]
  const ahead = (all ?? []).some(
    (item) => item.waits && !item.hold && item.failed === undefined && item.once === undefined,
  )
  useEffect(() => {
    if (ask && ahead) void model.client.request("live.control", { taskId, tabId, op: "yield", id: ask }).catch(() => {})
  }, [ask, ahead, model, taskId, tabId])
  const done = useMemo(() => landed(all ?? [], since, entries, working), [all, entries, working])
  useEffect(() => {
    tip.set(key, entries.at(-1)?.index ?? -1)
    if (done.length > 0) edit(key, (old) => old.filter((item) => !done.includes(item)))
  }, [done, entries, key])
  useEffect(() => {
    const stuck =
      idle || dead ? (all ?? []).filter((item) => item.waits && !item.hold && item.failed === undefined) : []
    if (stuck.length === 0) return
    let cancelled = false
    const timer = window.setTimeout(
      async () => {
        await Promise.allSettled(stuck.map((item) => pending.get(item.id)))
        if (cancelled) return
        await refresh?.()
        if (!cancelled)
          edit(key, (old) =>
            old.map((item) =>
              stuck.includes(item) ? { ...item, failed: { unconfirmed: true }, sending: false } : item,
            ),
          )
      },
      dead ? 0 : STUCK_MS,
    )
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [idle, dead, all, key, refresh])
  const items = (all ?? []).filter(
    (item) =>
      !done.includes(item) &&
      !lost.has(item.id) &&
      ((!item.hold && (!item.waits || item.sending)) || item.failed !== undefined),
  )
  const back = (item: Unsent) => editLeft(model, taskId, tabId, item)
  return items.map((item) => (
    <article key={item.id} className={s.chatTurnClass({ flash: false, role: "user" })} data-tp-part="unsent">
      <div ref={landIn} className={s.chatBubble(item.failed !== undefined)}>
        <Sent model={model} taskId={taskId} text={item.text} />
      </div>
      {item.sending && (item.failed === undefined || unanswered(item)) && <Sending />}
      {item.failed !== undefined && !item.sending && (
        <div className={s.CHAT_UNSENT} role="alert">
          <LeftActions
            item={item}
            why={typeof item.failed === "string" ? item.failed : unanswered(item) ? undefined : t("chatbar.notArrived")}
            onAgain={() =>
              void deliver(model, taskId, tabId, item.text, item.waits === true, {
                again: item.id,
                hold: item.hold === true || item.later === true,
              }).catch(() => {})
            }
            onEdit={() => back(item)}
            onRemove={() => removeLeft(model, taskId, tabId, item)}
          />
        </div>
      )}
    </article>
  ))
}

export function SentFollowUps({
  model,
  taskId,
  tabId,
  live,
  entries,
}: {
  model: AppModel
  taskId: string
  tabId: string
  live: HeadlessLive
  entries: readonly Entry[]
}) {
  const sent = live.followUpsSent
  const own = useStore(outbox)[liveKey(taskId, tabId)]
  const drawn = new Set((own ?? []).filter((item) => item.sending && item.failed === undefined).map(followUpKey))
  const straight = (own ?? []).flatMap((item) => {
    const id = followUpKey(item)
    const mine = id && goesStraightIn(live, item) && !sent?.some((one) => one.id === id)
    return mine ? [{ id, text: item.text, at: item.at ?? 0 }] : []
  })
  const flown = useRef(new Set<string>())
  for (const { id } of straight) flown.current.add(id)
  const sentAt = new Map((own ?? []).map((item) => [followUpKey(item), item.at]))
  const taken = (live.followUpsWaiting ?? []).flatMap((one) =>
    goingIn(live, one) ? [{ id: one.id, text: one.text, at: one.at ?? sentAt.get(one.id) ?? 0 }] : [],
  )
  const loadedFrom = Date.parse(entries[0]?.at ?? "")
  const unseen = (sent ?? []).filter((one) => !(one.at < loadedFrom))
  const items = notWritten([...unseen, ...taken, ...straight], entries).filter((item) => !drawn.has(item.id))
  useEffect(() => {
    for (const item of sent ?? []) markShown(item.text)
  }, [sent])
  return items.map((item) => (
    <article key={item.id} className={s.chatTurnClass({ flash: false, role: "user" })} data-tp-part="sent-follow-up">
      <div ref={flown.current.has(item.id) ? landIn : undefined} className={s.chatBubble(false)}>
        <Sent model={model} taskId={taskId} text={item.text} />
      </div>
    </article>
  ))
}

const goesStraightIn = (live: HeadlessLive | null | undefined, item: Unsent): boolean =>
  live?.takesMidTurn === "now" &&
  live.working &&
  item.waits === true &&
  !item.hold &&
  !item.later &&
  !item.sending &&
  item.failed === undefined &&
  !/^\//.test(item.text) &&
  !live.followUpsWaiting?.some((one) => one.id === followUpKey(item))

const goingIn = (live: HeadlessLive, one: HeadlessFollowUp): boolean =>
  one.taken === true || (one.step === true && live.takesMidTurn === "now" && !live.ask)

const landIn = (el: HTMLElement | null): void => {
  if (!el || el.dataset.in) return
  el.dataset.in = "1"
  const thread = el.closest('[data-tp-part="transcript-thread"]')
  if (thread) thread.scrollTop = thread.scrollHeight
  flyFromComposer(el)
}

interface WaitingRow {
  readonly id: string
  readonly text: string
  readonly full: string
  readonly images: readonly string[]
  readonly said: string
  readonly shared: boolean
  readonly sending?: boolean
  readonly nextStep?: boolean
  readonly localId?: number
  readonly followUp?: string
}

export function OutboxWaiting({
  model,
  taskId,
  tabId,
  onEdit,
}: {
  model: AppModel
  taskId: string
  tabId: string
  onEdit?: (item: { id: string; text: string; ask?: string; followUp: string }) => unknown
}) {
  const key = liveKey(taskId, tabId)
  const all = useStore(outbox)[key] ?? []
  const live = useStore(headlessLive)[key]
  const hidden = useStore(hiddenQueued)
  const sending = useStore(sendingNow)
  const [editing, setEditing] = useState<string | null>(null)
  const task = useRow(model, taskId)
  const readsAtOnce = midTurn(task, useStore(model.tabs)[taskId], tabId) === "readsAtOnce"
  const kept = useStore(keptFollowUps)[key]
  const shared = live ? live.followUpsWaiting : kept?.length ? kept : undefined
  const sharedIds = new Set((shared ?? []).map((item) => item.id))
  const takenIds = new Set((live?.took ?? []).filter((one) => !one.refused).map((one) => one.id))
  const dropped = all
    .filter((item) => {
      const id = followUpKey(item)
      return (
        shared !== undefined &&
        id !== undefined &&
        (sharedIds.has(id) || takenIds.has(id)) &&
        !pending.has(item.id) &&
        !(item.sending === true && item.failed === undefined)
      )
    })
    .map((item) => item.id)
  const forgot = dropped.join(",")
  useEffect(() => {
    if (forgot === "") return
    const ids = new Set(forgot.split(",").map(Number))
    edit(key, (items) => items.filter((item) => !ids.has(item.id)))
  }, [key, forgot])
  const sendingIds = new Set(
    all.filter((item) => item.sending === true && item.failed === undefined).map((item) => followUpKey(item)),
  )
  const sharedRows: WaitingRow[] = (shared ?? [])
    .filter((item) => !(live ? goingIn(live, item) : item.taken) && !sendingIds.has(item.id) && !hidden.has(item.id))
    .map((item) => {
      const said = { text: quoteOf(item), images: attached(item.text).images }
      return {
        id: item.id,
        text: refsAsText(said.text),
        full: said.text,
        images: said.images,
        said: item.text,
        shared: true,
        ...(item.sending || sending.has(item.id) ? { sending: true } : {}),
        nextStep: item.step === true,
        followUp: item.id,
      }
    })
  const localRows: WaitingRow[] = all
    .filter(
      (item) =>
        waitsInRow(item) &&
        !hidden.has(followUpKey(item) ?? String(item.id)) &&
        !goesStraightIn(live, item) &&
        (shared === undefined || (!sharedIds.has(followUpKey(item) ?? "") && !takenIds.has(followUpKey(item) ?? ""))),
    )
    .map((item) => {
      const said = { text: quoteOf({ text: item.text }), images: attached(item.text).images }
      return {
        id: String(item.id),
        text: refsAsText(said.text),
        full: said.text,
        images: said.images,
        said: item.text,
        shared: false,
        localId: item.id,
      }
    })
  const items = [...sharedRows, ...localRows]
  return (
    <QueueRows
      items={items}
      show={(item) => <RefText model={model} text={item.full} />}
      name={t("chatbar.waits")}
      tag={(item) => ({
        label: t(
          item.sending
            ? "chatbar.queuedSending"
            : item.nextStep
              ? "chatbar.waitsStep"
              : item.shared
                ? live
                  ? "chatbar.waitsTurn"
                  : "chatbar.waitsStart"
                : "chatbar.waits",
        ),
        plain: item.sending || item.nextStep || !item.shared,
      })}
      nowLabel={t("chatbar.sendNow")}
      editLabel={t("chatbar.queueEdit")}
      removeLabel={t("chatbar.queueRemove")}
      canEdit={(item) => item.shared}
      canRemove={(item) => item.shared}
      canNow={() => !readsAtOnce && live !== null}
      onNow={(item) =>
        void (
          item.followUp
            ? sendFollowUpNow(model, taskId, tabId, item.followUp)
            : sendNow(model, taskId, tabId, item.localId ?? Number(item.id))
        ).catch((err) => toast(sendError(err), "error"))
      }
      busy={(item) => (editing === item.id ? "edit" : null)}
      onEdit={(item) => {
        if (!item.followUp || editing !== null) return
        const match = all.find((one) => followUpKey(one) === item.followUp)
        setEditing(item.id)
        void Promise.resolve(
          onEdit?.({ id: item.followUp, text: item.said, ask: match?.ask, followUp: item.followUp }),
        ).finally(() => setEditing(null))
      }}
      onRemove={(item) => {
        if (item.followUp) void cancelFollowUp(model, taskId, tabId, item.followUp)
      }}
      before={(item) =>
        item.images
          .slice(0, 3)
          .map((path) => <ImageRef key={path} model={model} path={path} read={attachmentRead(path, taskId)} tiny />)
      }
    />
  )
}
