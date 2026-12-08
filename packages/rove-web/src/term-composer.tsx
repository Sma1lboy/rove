import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { AttachPicker, AttachmentThumbs, useAttachments, useFileDrop, withRefs } from "./attachments.tsx"
import type { BridgeClient } from "./bridge.ts"
import { EngineChips, ModeChip, QueueList, reclaimStopped, useChatPicker, useQueue } from "./chat-tools.tsx"
import { composerTakesFocus, focusOwner, overlayOpen, typingGoesToComposer } from "./esc-interrupt.ts"
import { GateAsks } from "./gate-asks.tsx"
import { headlessLive, liveKey } from "./headless-live.ts"
import { t } from "./i18n/index.ts"
import { composing } from "./ime.ts"
import { isTouch } from "./key-hints.ts"
import type { AppModel } from "./model.ts"
import { OutboxWaiting, type SendReply, deliver, sendError } from "./outbox.tsx"
import { usePromptField } from "./prompt-field.ts"
import { createStore, useStore } from "./store.ts"
import { draftKey, getDraft, leftAfterSend, setDraft, subscribeDrafts } from "./term-drafts.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { GATE_STACK, SendOrStop, chatMic, chatTool } from "./ui/chat-composer.tsx"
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
import { voiceTouch } from "./voice/this-browser.ts"

const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"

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
  chat = false,
  lead = false,
}: {
  model: AppModel
  taskId: string
  tabId: string
  inPackage?: { readonly placeholder?: string; readonly sendLabel?: string }
  faint?: boolean
  chat?: boolean
  lead?: boolean
}) {
  const payload = useStore(model.tasks)
  const task = payload?.tasks.find((row) => row.id === taskId)
  const local = task !== undefined
  const key = draftKey(taskId, tabId)
  const readDraft = () => getDraft(key)
  const text = useSyncExternalStore(subscribeDrafts, readDraft, readDraft)
  const [busy, setBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  const turn = task?.tabStatus?.[tabId]?.kind
  const live = useStore(headlessLive)[liveKey(taskId, tabId)]
  const queue = useQueue(model, taskId, tabId, turn, chat)
  const { attachments, attach, remove, ready, clear } = useAttachments(
    model,
    (message) => toast(message, "error"),
    chat ? `rove.web.attach.${key}` : undefined,
    taskId,
  )
  const field = useRef<HTMLTextAreaElement>(null)
  const preparing = useRef(false)
  useEffect(() => {
    if (!lead || !local) return
    const owner = () => focusOwner(document.activeElement instanceof HTMLElement ? document.activeElement : null)
    const focus = () => field.current?.focus({ preventScroll: true })
    const take = () => {
      if (composerTakesFocus(owner(), { overlay: overlayOpen(), touch: isTouch() })) focus()
    }
    take()
    const offSelection = model.selection?.subscribe(() => {
      if (model.selection.get().taskId === taskId) take()
    })
    const onKey = (e: KeyboardEvent) => {
      if (typingGoesToComposer(e, owner(), overlayOpen())) focus()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      offSelection?.()
      window.removeEventListener("keydown", onKey)
    }
  }, [lead, local, model.selection, taskId])
  const hosted = useVoiceHosted(model.client)
  const [typing, setTyping] = useState(false)
  const prompt = usePromptField({ onChange: (next) => setDraft(key, next), onEnter: () => void send() })
  const heard = useRef<Heard | null>(null)
  const sent = useRef("")
  const picker = useChatPicker({ model, task, on: chat, text, setText: (next) => setDraft(key, next), field })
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
  const send = async (draft = text, hold = false): Promise<boolean> => {
    if (preparing.current || (draft.trim() === "" && attachments.length === 0)) return false
    const ahead = chat === true && !hold
    const wipe = (): void => {
      setDraft(key, chat ? leftAfterSend(getDraft(key), draft) : "")
      clear()
    }
    let prompt = ""
    const undo = (): void => {
      if (hold && chat) setDraft(key, getDraft(key).trim() ? `${prompt}\n${getDraft(key)}` : prompt)
    }
    preparing.current = true
    setBusy(true)
    try {
      try {
        prompt = withRefs(draft.trim(), await ready()).trim()
      } finally {
        preparing.current = false
      }
      if (!prompt) return false
      const going = ahead
        ? deliver(model, taskId, tabId, prompt, running)
        : model.client.request<SendReply>("tab.send", { taskId, tabId, prompt, ...(hold ? { queue: true } : {}) })
      if (chat) wipe()
      if (ahead) setBusy(false)
      const res = await going
      if (res.queued) toast(t("chatbar.queuedToast"))
      else if (!res.delivered) {
        if (!ahead) toast(t("layout.composerNotSent", { reason: res.reason ?? "" }), "error")
        undo()
        return ahead
      }
      if (!chat) wipe()
      sent.current = res.queued ? sent.current : prompt
      if (res.queued) void queue.refresh()
      window.setTimeout(() => setTyping(false), GROW_MS)
      if (heard.current) void learnFromSend(model.client, heard.current, draft)
      heard.current = null
      return true
    } catch (err) {
      if (!ahead) toast(sendError(err), "error")
      undo()
      return ahead
    } finally {
      setBusy(false)
    }
  }
  const fileDrop = useFileDrop(attach)
  if (!local || !task) return null
  const stop = async () => {
    setStopping(true)
    try {
      await model.client.request("tab.interrupt", { taskId, tabId })
      const left = await reclaimStopped(model, taskId, tabId)
      if (left === null) return
      const squash = (words: string) => words.replace(/\s+/g, "")
      const back = squash(left) === squash(sent.current) ? sent.current : left
      const typed = getDraft(key)
      setDraft(key, typed.trim() ? `${back}\n${typed}` : back)
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error")
    } finally {
      setStopping(false)
    }
  }
  const editHeld = async (item: { id: string; text: string }) => {
    if (await queue.cancel(item.id)) {
      setDraft(key, text.trim() ? `${text.trimEnd()}\n${item.text}` : item.text)
      field.current?.focus()
    } else toast(t("chatbar.queuePasting"), "error")
  }
  const running = turn === "running" || live?.working === true
  const empty = text.trim() === "" && attachments.length === 0
  const gates = chat ? (payload?.gates ?? []).filter((gate) => gate.status === "open" && gate.taskId === taskId) : []
  const onFiles = attach
  const talk = {
    client: model.client,
    context: () => ({ draft: text, taskId, tabId }),
    onText: (spoken: string) => void insertDictated(spoken),
    disabled: busy,
  }
  const voiceFirst = hosted === true && voiceTouch() && !typing && text === ""
  const toKeys = () => {
    flushSync(() => setTyping(true))
    field.current?.focus()
  }
  const bar = (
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
      busy={busy && !chat}
      attached={
        attachments.length > 0 && <AttachmentThumbs attachments={attachments} onRemove={remove} returnFocus={field} />
      }
      attach={
        <AttachPicker
          className={chat ? chatTool() : composerAttach()}
          title={t("layout.composerAttach")}
          disabled={busy}
          onFiles={onFiles}
        >
          <span className="sr-only">{t("layout.composerAttach")}</span>
          <ClipGlyph />
        </AttachPicker>
      }
      dictate={
        chat ? undefined : <DictationButton {...talk} look={composerMic} face={(state) => <MicFace state={state} />} />
      }
      menu={picker.menu}
      queue={
        chat && (
          <>
            <OutboxWaiting model={model} taskId={taskId} tabId={tabId} />
            <QueueList
              items={queue.items}
              onEdit={(item) => void editHeld(item)}
              onRemove={(item) => void queue.cancel(item.id)}
            />
          </>
        )
      }
      bar={
        chat
          ? {
              start: <ModeChip model={model} task={task} tabId={tabId} />,
              end: (
                <>
                  <EngineChips model={model} task={task} tabId={tabId} />
                  {!voiceFirst && (
                    <DictationButton {...talk} look={chatMic} face={(state) => <MicFace state={state} />} />
                  )}
                  <SendOrStop
                    stops={running && empty}
                    ready={!empty}
                    busy={busy || stopping}
                    sendLabel={running ? t("chatbar.sendOrQueue", { key: MOD_KEY }) : t("chatbar.send")}
                    stopLabel={t("chatbar.stop")}
                    onStop={() => void stop()}
                  />
                </>
              ),
            }
          : undefined
      }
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
      onChange={(e) => {
        prompt.onChange(e)
        picker.track(e.currentTarget)
      }}
      onSelect={(e) => picker.track(e.currentTarget)}
      onKeyDown={(e) => {
        if (picker.onKeyDown(e)) return
        if (chat && e.key === "Enter" && (e.metaKey || e.ctrlKey) && !composing(e)) {
          e.preventDefault()
          void send(text, true)
        } else prompt.onKeyDown(e)
      }}
      onPaste={fileDrop.onPaste}
      drop={fileDrop.drop}
      dropHint={fileDrop.over ? t("layout.composerDrop") : undefined}
      onBlur={() => {
        picker.blur()
        if (text === "") setTyping(false)
      }}
      onSend={() => void send()}
    />
  )
  if (gates.length === 0) return bar
  return (
    <>
      <div className={GATE_STACK}>
        <GateAsks model={model} gates={gates} />
      </div>
      {bar}
    </>
  )
}
