import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { QueueRows } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useEffect, useMemo } from "react"
import { flyFromComposer } from "../bots/bot-hello.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { draftKey, getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { EngineFailure } from "../terminal/failure/engine-failure.tsx"
import { toast } from "../ui.ts"
import * as s from "../ui/chat/transcript.ts"
import { liveKey } from "./headless-live.ts"
import { MarkdownView } from "./markdown-view.tsx"
import { type Unsent, deliver, edit, landed, outbox, pending, sendError, sendNow, since, tip } from "./outbox-store.ts"
import { type Entry, splitImageRefs } from "./transcript-data.ts"
import { ImageRef } from "./transcript-image.tsx"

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
  sendNow,
  useWaking,
} from "./outbox-store.ts"

const STUCK_MS = 4000

function Sent({ model, text }: { model: AppModel; text: string }) {
  const said = splitImageRefs(text)
  return (
    <>
      {said.text !== "" && <MarkdownView source={said.text} />}
      {said.images.length > 0 && (
        <div className={s.CHAT_IMAGES}>
          {said.images.map((path) => (
            <ImageRef key={path} model={model} path={path} />
          ))}
        </div>
      )}
    </>
  )
}

export function Outbox({
  model,
  taskId,
  tabId,
  entries,
  idle,
  refresh,
  ask,
}: {
  model: AppModel
  taskId: string
  tabId: string
  entries: readonly Entry[]
  idle?: boolean
  refresh?: () => Promise<void>
  ask?: string
}) {
  const key = liveKey(taskId, tabId)
  const all = useStore(outbox)[key]
  const ahead = (all ?? []).some((item) => item.waits && !item.hold && item.failed === undefined)
  useEffect(() => {
    if (ask && ahead) void model.client.request("live.control", { taskId, tabId, op: "yield", id: ask }).catch(() => {})
  }, [ask, ahead, model, taskId, tabId])
  const done = useMemo(() => landed(all ?? [], since, entries), [all, entries])
  useEffect(() => {
    tip.set(key, entries.at(-1)?.index ?? -1)
    if (done.length > 0) edit(key, (old) => old.filter((item) => !done.includes(item)))
  }, [done, entries, key])
  useEffect(() => {
    const stuck = idle ? (all ?? []).filter((item) => item.waits && !item.hold && item.failed === undefined) : []
    if (stuck.length === 0) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      await Promise.allSettled(stuck.map((item) => pending.get(item.id)))
      if (cancelled) return
      await refresh?.()
      if (!cancelled)
        edit(key, (old) =>
          old.map((item) => (stuck.includes(item) ? { ...item, failed: { unconfirmed: true } } : item)),
        )
    }, STUCK_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [idle, all, key, refresh])
  const items = (all ?? []).filter(
    (item) => !done.includes(item) && ((!item.hold && (!item.waits || item.sending)) || item.failed !== undefined),
  )
  const back = (item: Unsent): void => {
    const draft = draftKey(taskId, tabId)
    const typed = getDraft(draft)
    setDraft(draft, typed.trim() ? `${item.text}\n${typed}` : item.text)
    edit(key, (old) => old.filter((one) => one.id !== item.id))
  }
  const resend = (item: Unsent): void =>
    void deliver(model, taskId, tabId, item.text, item.waits === true, {
      again: item.id,
      hold: item.hold === true,
    }).catch(() => {})
  return items.map((item) => (
    <article key={item.id} className={s.chatTurnClass({ flash: false, role: "user" })} data-tp-part="unsent">
      <div
        ref={(el) => {
          if (!el || el.dataset.in) return
          el.dataset.in = "1"
          const thread = el.closest('[data-tp-part="transcript-thread"]')
          if (thread) thread.scrollTop = thread.scrollHeight
          flyFromComposer(el)
        }}
        className={s.chatBubble(item.failed !== undefined)}
      >
        <Sent model={model} text={item.text} />
      </div>
      {item.sending && !item.failed && (
        <output className="text-subtle" aria-label={t("chatbar.sending")}>
          <Dots />
        </output>
      )}
      {item.failed !== undefined && item.failure && (
        <div className="mt-1 flex max-w-full flex-col items-end gap-1.5">
          <EngineFailure model={model} failure={item.failure} at={{ taskId, tabId }} onRetry={() => resend(item)} />
          <Button variant="link" onClick={() => back(item)}>
            {t("chatbar.queueEdit")}
          </Button>
        </div>
      )}
      {item.failed !== undefined && !item.failure && (
        <div className={s.CHAT_UNSENT} role="alert">
          <span className="min-w-0 truncate">
            {typeof item.failed === "string" ? item.failed : t("chatbar.notArrived")}
          </span>
          <Button variant="link" onClick={() => resend(item)}>
            {t("chatbar.resend")}
          </Button>
          <Button variant="link" onClick={() => back(item)}>
            {t("chatbar.queueEdit")}
          </Button>
        </div>
      )}
    </article>
  ))
}

export function OutboxWaiting({ model, taskId, tabId }: { model: AppModel; taskId: string; tabId: string }) {
  const all = useStore(outbox)[liveKey(taskId, tabId)] ?? []
  const items = all
    .filter((item) => item.waits && !item.hold && !item.sending && item.failed === undefined)
    .map((item) => ({ id: String(item.id), ...splitImageRefs(item.text) }))
  return (
    <QueueRows
      items={items}
      tag={
        <span className="flex" role="img" aria-label={t("chatbar.waits")} title={t("chatbar.waits")}>
          <Icon name="clock" />
        </span>
      }
      nowLabel={t("chatbar.sendNow")}
      onNow={(item) =>
        void sendNow(model, taskId, tabId, Number(item.id)).catch((err) => toast(sendError(err), "error"))
      }
      before={(item) => item.images.map((path) => <ImageRef key={path} model={model} path={path} tiny />)}
    />
  )
}
