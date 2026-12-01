/**
 * Typing to an engine on a phone: a message is composed in a native field (the soft keyboard's autocorrect,
 * dictation and paste work there, unlike in xterm) and sent whole with `tab.send`, which pastes and submits it
 * through the engine's own composer, the way `rove api send` does. A busy engine queues or steers it with its
 * own input queue; Rove holds nothing. A draft survives switching tabs; it is cleared once the engine took it.
 */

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
/** Held takes the computer has but has not sent yet, by draft key: the hold control says so until they land. */
const onTheirWay = createStore<Readonly<Record<string, number>>>({})
/** Past this a take the bridge never reported on stops showing as on its way (a bridge restart drops its events). */
const ON_THEIR_WAY_MS = 60_000
const settle = (key: string): void => {
  const now = onTheirWay.get()
  if (!now[key]) return
  const { [key]: count = 0, ...rest } = now
  onTheirWay.set(count > 1 ? { ...rest, [key]: count - 1 } : rest)
}

/** A held take the computer could not send goes back into its tab's draft, whichever tab is on screen. */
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
}: {
  model: AppModel
  taskId: string
  tabId: string
  /** Drawn by a theme package (`ui.Composer`): shown on a desktop too, with its own placeholder and a Send button. */
  inPackage?: { readonly placeholder?: string; readonly sendLabel?: string }
}) {
  // Another machine's rows are read-only here, as in the TUI: nothing is sent to them.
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
  // Talking comes first on a phone: the field shows only for a draft or a tap on the hold control.
  const hosted = useVoiceHosted(model.client)
  const [typing, setTyping] = useState(false)
  const snippets = useSnippetSuggest({
    value: text,
    onChange: (next) => setDraft(key, next),
    area: field,
    listClassName: "m-0",
    // The return key sends; there is no Send button.
    onEnter: () => void send(),
  })
  // What dictation put in the draft, so the send can tell the sidecar which words the user fixed.
  const heard = useRef<Heard | null>(null)
  // Lands at the caret of the draft. A tap or a plain hold stops there, to be read before it goes to the engine.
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
  // A hold slid up goes straight to the engine: the bar never flips to the field on the way. Only a send
  // that fails leaves the words in the field, so nothing said is lost.
  const sendSpoken = async (spoken: string) => {
    const draft = text.trim() ? `${text.trimEnd()} ${spoken}` : spoken
    if (!(await send(draft))) setDraft(key, draft)
  }
  const sendDictated = (spoken: string) => void sendSpoken(spoken)
  useEffect(() => restoreUnsentTakes(model.client), [model.client])
  // A hold let go in place is the computer's from there: it transcribes and sends, and the phone is free.
  const handoff = async () => ({ taskId, tabId, prefix: withRefs(text.trim(), await ready()).trim() })
  const sending = (useStore(onTheirWay)[key] ?? 0) > 0
  const handedOff = () => {
    onTheirWay.set({ ...onTheirWay.get(), [key]: (onTheirWay.get()[key] ?? 0) + 1 })
    window.setTimeout(() => settle(key), ON_THEIR_WAY_MS)
    setDraft(key, "")
    clear()
    heard.current = null
  }
  /** True once the engine has it. */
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
      // The emptied field shrinks back to one line first, then gives way to the hold control.
      window.setTimeout(() => setTyping(false), GROW_MS)
      if (heard.current) void learnFromSend(model.client, heard.current, draft)
      heard.current = null
      return true
    } catch (err) {
      // A bridge older than this page has no `tab.send`: say so rather than print `unknown op`.
      const code = err instanceof BridgeRequestError ? err.code : undefined
      // The engine waits at a menu: a send would paste into it and Enter would take its highlighted option.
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
  // Attaching keeps the voice row: what is said next goes with the files.
  const voiceFirst = hosted === true && isTouch() && !typing && text === ""
  const toKeys = () => {
    // Synchronously, inside the tap: iOS raises the keyboard only for a focus the gesture itself made.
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
      composerKey={key}
      fieldRef={field}
      suggest={snippets.list}
      {...snippets.field}
      onPaste={fileDrop.onPaste}
      drop={fileDrop.drop}
      dropHint={fileDrop.over ? t("layout.composerDrop") : undefined}
      // An empty field left alone is the hold control again.
      onBlur={() => text === "" && setTyping(false)}
      onSend={() => void send()}
    />
  )
}
