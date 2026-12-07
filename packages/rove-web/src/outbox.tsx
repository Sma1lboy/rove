import { useEffect, useMemo, useRef } from "react"
import { flyFromComposer } from "./bot-hello.tsx"
import { BridgeRequestError } from "./bridge.ts"
import { liveKey } from "./headless-live.ts"
import { t } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { createStore, useStore } from "./store.ts"
import { draftKey, getDraft, setDraft } from "./term-drafts.ts"
import { type Entry, splitImageRefs } from "./transcript-data.ts"
import { ImageRef } from "./transcript-image.tsx"
import { Button } from "./ui/button.tsx"
import * as s from "./ui/transcript.ts"

export interface Unsent {
  readonly id: number
  readonly text: string
  readonly failed?: string
  readonly waits?: boolean
}

export interface SendReply {
  readonly delivered: boolean
  readonly queued?: boolean
  readonly reason?: string
}

export const outbox = createStore<Readonly<Record<string, readonly Unsent[]>>>({})
const shown = new Set<string>()
const squash = (text: string): string => text.replace(/\s+/g, "")
let ids = 0

export const flies = (entry: Entry): boolean =>
  entry.role === "user" && Date.now() - Date.parse(entry.at) < 6000 && !shown.has(squash(entry.text))

function edit(key: string, change: (items: readonly Unsent[]) => readonly Unsent[]): void {
  outbox.set({ ...outbox.get(), [key]: change(outbox.get()[key] ?? []) })
}

export function sendError(err: unknown): string {
  const code = err instanceof BridgeRequestError ? err.code : undefined
  if (code === "UNKNOWN_OP") return t("layout.composerOldBridge")
  if (code === "AWAITING_PERMISSION") return t("layout.composerAtMenu")
  return err instanceof Error ? err.message : String(err)
}

export function landed(waiting: readonly Unsent[], since: ReadonlyMap<number, number>, entries: readonly Entry[]) {
  return waiting.filter((item) => {
    const after = entries.filter((entry) => entry.index > (since.get(item.id) ?? -1))
    return after.some(
      (entry) =>
        (entry.role === "assistant" && !item.waits) ||
        (entry.role === "user" && squash(entry.text).includes(squash(item.text))),
    )
  })
}

export async function deliver(
  model: AppModel,
  taskId: string,
  tabId: string,
  prompt: string,
  waits: boolean,
  again?: number,
): Promise<SendReply> {
  const key = liveKey(taskId, tabId)
  const id = again ?? ++ids
  shown.add(squash(prompt))
  edit(key, (items) => [...items.filter((item) => item.id !== id), { id, text: prompt, ...(waits ? { waits } : {}) }])
  const fail = (failed: string) =>
    edit(key, (items) => items.map((item) => (item.id === id ? { ...item, failed } : item)))
  try {
    const res = await model.client.request<SendReply>("tab.send", { taskId, tabId, prompt })
    if (res.queued) edit(key, (items) => items.filter((item) => item.id !== id))
    else if (!res.delivered) fail(t("layout.composerNotSent", { reason: res.reason ?? "" }))
    return res
  } catch (err) {
    fail(sendError(err))
    throw err
  }
}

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

export function Outbox(props: {
  model: AppModel
  taskId: string
  tabId: string
  entries: readonly Entry[]
  waiting: boolean
}) {
  const { model, taskId, tabId, entries } = props
  const key = liveKey(taskId, tabId)
  const all = useStore(outbox)[key]
  const items = useMemo(
    () => (all ?? []).filter((item) => (item.waits === true) === props.waiting),
    [all, props.waiting],
  )
  const since = useRef(new Map<number, number>()).current
  for (const item of items) if (!since.has(item.id)) since.set(item.id, entries.at(-1)?.index ?? -1)
  useEffect(() => {
    const done = landed(
      items.filter((item) => !item.failed),
      since,
      entries,
    )
    if (done.length > 0) edit(key, (old) => old.filter((item) => !done.includes(item)))
  }, [items, entries, key, since])
  const back = (item: Unsent): void => {
    const draft = draftKey(taskId, tabId)
    const typed = getDraft(draft)
    setDraft(draft, typed.trim() ? `${item.text}\n${typed}` : item.text)
    edit(key, (old) => old.filter((one) => one.id !== item.id))
  }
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
        className={s.chatBubble(item.failed !== undefined || item.waits === true)}
      >
        <Sent model={model} text={item.text} />
      </div>
      {item.waits && item.failed === undefined && <div className={s.CHAT_WAITS}>{t("chatbar.waits")}</div>}
      {item.failed !== undefined && (
        <div className={s.CHAT_UNSENT} role="alert">
          <span className="min-w-0 truncate">{item.failed}</span>
          <Button
            variant="link"
            onClick={() => void deliver(model, taskId, tabId, item.text, item.waits === true, item.id).catch(() => {})}
          >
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
