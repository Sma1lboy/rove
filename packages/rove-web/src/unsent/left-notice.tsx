import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { type ReactNode, useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { wroteUnder } from "../terminal/composer/question-hold.ts"
import { draftKey, getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { liveKey } from "../transcript/headless-live.ts"
import { type Unsent, deliver, edit, lost, outbox, unanswered } from "../transcript/outbox-store.ts"
import { RefText } from "../transcript/refs/ref-text.tsx"
import { backToComposer } from "../transcript/uploads/refs.ts"
import { UNSENT_NOTICE } from "../ui/shell/shell.ts"
import { settleChat, wordsOf } from "./claim.ts"
import { type Send, dropSend, onceKey, recordSend, sends } from "./log.ts"

const DEDUPED_MS = 10 * 60_000

export const typeBack = (box: string, text: string): void => {
  const typed = getDraft(box)
  setDraft(box, typed.trim() ? `${text}\n${typed}` : text)
}

export function removeLeft(model: AppModel, taskId: string, tabId: string, item: Unsent): void {
  const { id, followUp } = item
  if (followUp)
    /* act-ok: 1 left notice clears at once */
    void model.client.request("queue.cancel", { id: followUp, taskId, tabId, followUp: true }).catch(() => {})
  edit(liveKey(taskId, tabId), (old) => old.filter((one) => one.id !== id))
}

export function editLeft(model: AppModel, taskId: string, tabId: string, item: Unsent): void {
  const box = draftKey(taskId, tabId)
  if (item.ask !== undefined && !getDraft(box).trim()) wroteUnder(box, item.ask)
  backToComposer(model, taskId, tabId, [{ text: item.text }])
  removeLeft(model, taskId, tabId, item)
}

function useMayRepeat(once: string | undefined, at = 0): boolean {
  const [, tick] = useState(0)
  useEffect(() => {
    const wait = at + DEDUPED_MS - Date.now()
    if (!once || wait <= 0) return
    const timer = setTimeout(() => tick((n) => n + 1), wait + 50)
    return () => clearTimeout(timer)
  }, [once, at])
  return once !== undefined && Date.now() - at > DEDUPED_MS
}

export function LeftActions(props: {
  item: { readonly once?: string; readonly at?: number; readonly files?: string }
  why?: string
  onAgain?: () => void
  onEdit?: () => void
  onRemove: () => void
}) {
  const { item } = props
  const repeats = useMayRepeat(item.once, item.at)
  return (
    <>
      <span className="min-w-0">{props.why ?? t("chatbar.unsure")}</span>
      {repeats && <span className="min-w-0 basis-full text-muted-foreground">{t("chatbar.mayRepeat")}</span>}
      {!item.files && props.onAgain && (
        <Button variant="link" hit="tight" onClick={props.onAgain}>
          {t("chatbar.resend")}
        </Button>
      )}
      {props.onEdit && (
        <Button variant="link" hit="tight" onClick={props.onEdit}>
          {t("chatbar.queueEdit")}
        </Button>
      )}
      <Button variant="link" hit="tight" onClick={props.onRemove}>
        {t("chatbar.queueRemove")}
      </Button>
    </>
  )
}

function LeftRow({ text, ...actions }: { text: ReactNode } & Parameters<typeof LeftActions>[0]) {
  return (
    <Arrive fresh plain leave={() => true}>
      <div className={`m-1 ${UNSENT_NOTICE}`} role="alert" data-tp-part="left-unsent">
        {text && <span className="line-clamp-3 min-w-0 basis-full wrap-anywhere text-foreground">{text}</span>}
        <LeftActions {...actions} />
      </div>
    </Arrive>
  )
}

export function LeftUnsent({
  model,
  taskId,
  tabId,
  cue,
  chat,
}: { model: AppModel; taskId: string; tabId: string; cue: unknown; chat: boolean }) {
  const key = liveKey(taskId, tabId)
  const items = (useStore(outbox)[key] ?? []).filter(
    (item) => item.failed !== undefined && !item.sending && (!chat || lost.has(item.id)),
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: `cue` is the tab's status, the sign that it may have read the message
  useEffect(() => void settleChat(model, key), [model, key, cue])
  const remove = (item: Unsent) => removeLeft(model, taskId, tabId, item)
  return items.map((item) => (
    <LeftRow
      key={item.id}
      text={item.text && <RefText model={model} text={item.text} />}
      item={item}
      why={typeof item.failed === "string" ? item.failed : unanswered(item) ? undefined : t("chatbar.notArrived")}
      onAgain={() =>
        void deliver(model, taskId, tabId, item.text, false, { again: item.id, hold: item.hold === true }).then(
          (res) => !chat && res.delivered && remove(item),
          () => {},
        )
      }
      onEdit={() => editLeft(model, taskId, tabId, item)}
      onRemove={() => remove(item)}
    />
  ))
}

export function LeftInGroup(props: {
  model: AppModel
  id: string
  thread?: string
  updated: unknown
  onEdit: (text: string, files: readonly { readonly path: string; readonly name: string }[]) => void
  onSent: () => void
}) {
  const { model, id, thread } = props
  const mine = useStore(sends).filter(
    (send) => send.left && !send.taking && send.args.id === id && (!thread || send.args.thread === thread),
  )
  const again = (send: Send) => {
    const { left: _left, failed, ...rest } = send
    const once = failed ? onceKey() : send.once
    dropSend(send.once)
    recordSend({ ...rest, once })
    model.client
      /* act-ok: 3 resend notice waits on the reply */
      .request("bots.groupSend", { ...send.args, updated: props.updated, once })
      .then(props.onSent, () => recordSend({ ...send, once: onceKey(), failed: true }))
  }
  return mine.map((send) => (
    <LeftRow
      key={send.once}
      text={wordsOf(send)}
      item={send.failed ? { files: send.files } : send}
      why={
        send.files ? t("chatbar.filesLost", { names: send.files }) : send.failed ? t("chatbar.notArrived") : undefined
      }
      onAgain={() => again(send)}
      onEdit={
        send.args.thread === thread
          ? () => {
              props.onEdit(wordsOf(send), (send.args.files as { path: string; name: string }[] | undefined) ?? [])
              dropSend(send.once)
            }
          : undefined
      }
      onRemove={() => dropSend(send.once)}
    />
  ))
}
