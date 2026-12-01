import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { AttachPicker, AttachmentThumbs, useAttachments, useFileDrop, withRefs } from "./attachments.tsx"
import { type BridgeClient, BridgeRequestError } from "./bridge.ts"
import { t } from "./i18n/index.ts"
import { isTouch } from "./key-hints.ts"
import type { AppModel } from "./model.ts"
import { useSnippetSuggest } from "./snippet-suggest.tsx"
import { createStore, useStore } from "./store.ts"
import { draftKey, getDraft, setDraft, subscribeDrafts } from "./term-drafts.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { GROW_MS } from "./ui/grow.ts"
import {
  ClipGlyph,
  HoldFace,
  MicFace,
  TermComposerBar,
  composerAttach,
  composerHoldInBar,
  composerMic,
} from "./ui/term-composer.tsx"
import { DictationButton, useVoiceHosted } from "./voice/dictation-button.tsx"
import { type Heard, afterTake, learnFromSend } from "./voice/learn.ts"

interface SendReply {
  readonly delivered: boolean
  readonly reason?: string
}

const restoring = new WeakSet<BridgeClient>()
const onTheirWay = createStore<Readonly<Record<string, number>>>({})
const ON_THEIR_WAY_MS = 60_000
const settle = (key: string): void => {
  const now = onTheirWay.get()
  if (!now[key]) return
  const { [key]: count = 0, ...rest } = now
  onTheirWay.set(count > 1 ? { ...rest, [key]: count - 1 } : rest)
}

function restoreUnsentTakes(client: BridgeClient): void {
  if (restoring.has(client)) return
  restoring.add(client)
  client.on("voice.sendFailed", (data) => {
    const take = data as { taskId?: string; tabId?: string | null; text?: string; prefix?: string; reason?: string }
    const key = take.taskId && take.tabId ? draftKey(take.taskId, take.tabId) : null
    const words = [key ? getDraft(key) : "", take.prefix, take.text].filter(Boolean).join(" ")
    if (key && words) setDraft(key, words)
    if (key) settle(key)
    toast(t("layout.composerNotSent", { reason: take.reason ?? "" }), "error")
  })
  client.on("voice.sent", (data) => {
    const take = data as { taskId?: string; tabId?: string | null }
    if (take.taskId && take.tabId) settle(draftKey(take.taskId, take.tabId))
  })
}

export function TermComposer({
  model,
  taskId,
  tabId,
  inPackage,
  faint,
}: {
  model: AppModel
  taskId: string
  tabId: string
  inPackage?: { readonly placeholder?: string; readonly sendLabel?: string }
  faint?: boolean
}) {
  const task = useStore(model.tasks)?.tasks.find((row) => row.id === taskId)
  const local = task !== undefined
  const key = draftKey(taskId, tabId)
  const text = useSyncExternalStore(subscribeDrafts, () => getDraft(key))
  const [busy, setBusy] = useState(false)
  const { attachments, attach, remove, ready, clear } = useAttachments(
    model,
    (message) => toast(message, "error"),
    undefined,
    taskId,
  )
  const field = useRef<HTMLTextAreaElement>(null)
  const hosted = useVoiceHosted(model.client)
  const [typing, setTyping] = useState(false)
  const snippets = useSnippetSuggest({
    value: text,
    onChange: (next) => setDraft(key, next),
    area: field,
    listClassName: "m-0",
    onEnter: () => void send(),
  })
  const heard = useRef<Heard | null>(null)
  const insertDictated = (spoken: string): void => {
    const el = field.current
    const at = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    const glue = at > 0 && !/\s$/.test(text.slice(0, at)) ? " " : ""
    const next = `${text.slice(0, at)}${glue}${spoken}${text.slice(end)}`
    setDraft(key, next)
    const caret = at + glue.length + spoken.length
    heard.current = afterTake(heard.current, text, next, at, end, [at + glue.length, caret])
    requestAnimationFrame(() => el?.setSelectionRange(caret, caret))
  }
  const sendSpoken = async (spoken: string) => {
    const draft = text.trim() ? `${text.trimEnd()} ${spoken}` : spoken
    if (!(await send(draft))) setDraft(key, draft)
  }
  const sendDictated = (spoken: string) => void sendSpoken(spoken)
  useEffect(() => restoreUnsentTakes(model.client), [model.client])
  const handoff = async () => ({ taskId, tabId, prefix: withRefs(text.trim(), await ready()).trim() })
  const sending = (useStore(onTheirWay)[key] ?? 0) > 0
  const handedOff = () => {
    onTheirWay.set({ ...onTheirWay.get(), [key]: (onTheirWay.get()[key] ?? 0) + 1 })
    window.setTimeout(() => settle(key), ON_THEIR_WAY_MS)
    setDraft(key, "")
    clear()
    heard.current = null
  }
  const send = async (draft = text): Promise<boolean> => {
    setBusy(true)
    try {
      const prompt = withRefs(draft.trim(), await ready()).trim()
      if (!prompt) return false
      const res = await model.client.request<SendReply>("tab.send", { taskId, tabId, prompt })
      if (!res.delivered) {
        toast(t("layout.composerNotSent", { reason: res.reason ?? "" }), "error")
        return false
      }
      setDraft(key, "")
      clear()
      window.setTimeout(() => setTyping(false), GROW_MS)
      if (heard.current) void learnFromSend(model.client, heard.current, draft)
      heard.current = null
      return true
    } catch (err) {
      const code = err instanceof BridgeRequestError ? err.code : undefined
      const message =
        code === "UNKNOWN_OP"
          ? t("layout.composerOldBridge")
          : code === "AWAITING_PERMISSION"
            ? t("layout.composerAtMenu")
            : err instanceof Error
              ? err.message
              : String(err)
      toast(message, "error")
      return false
    } finally {
      setBusy(false)
    }
  }
  const fileDrop = useFileDrop(attach)
  if (!local) return null
  const onFiles = attach
  const talk = {
    client: model.client,
    context: () => ({ draft: text, taskId, tabId }),
    onText: (spoken: string) => void insertDictated(spoken),
    disabled: busy,
  }
  const voiceFirst = hosted === true && isTouch() && !typing && text === ""
  const toKeys = () => {
    flushSync(() => setTyping(true))
    field.current?.focus()
  }
  return (
    <TermComposerBar
      value={text}
      placeholder={inPackage?.placeholder ?? t("layout.composerPlaceholder")}
      inPackage={
        inPackage && {
          send: inPackage.sendLabel ? (
            <Button
              variant="filled"
              type="submit"
              className="m-1 flex-none"
              data-tp-part="composer-send"
              disabled={busy}
            >
              {inPackage.sendLabel}
            </Button>
          ) : undefined,
        }
      }
      busy={busy}
      attached={attachments.length > 0 && <AttachmentThumbs attachments={attachments} onRemove={remove} />}
      attach={
        <AttachPicker className={composerAttach()} title={t("layout.composerAttach")} disabled={busy} onFiles={onFiles}>
          <span className="sr-only">{t("layout.composerAttach")}</span>
          <ClipGlyph />
        </AttachPicker>
      }
      dictate={<DictationButton {...talk} look={composerMic} face={(state) => <MicFace state={state} />} />}
      voice={
        voiceFirst ? (
          <DictationButton
            {...talk}
            onSend={sendDictated}
            handoff={handoff}
            onHandedOff={handedOff}
            look={composerHoldInBar}
            onTap={toKeys}
            idle={t(sending ? "voice.sending" : "voice.holdOrType")}
            face={(state) => (
              <HoldFace
                state={state}
                idle={t(sending ? "voice.sending" : "voice.holdOrType")}
                working={t("voice.working")}
                slide={t("voice.slideToEdit")}
                release={t("voice.tipEdit")}
              />
            )}
          />
        ) : undefined
      }
      faint={faint}
      composerKey={key}
      fieldRef={field}
      suggest={snippets.list}
      {...snippets.field}
      onPaste={fileDrop.onPaste}
      drop={fileDrop.drop}
      dropHint={fileDrop.over ? t("layout.composerDrop") : undefined}
      onBlur={() => text === "" && setTyping(false)}
      onSend={() => void send()}
    />
  )
}
