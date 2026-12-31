import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { SendOrStop, chatMic, chatTool } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { focusAfterPress } from "@sma1lboy/rove-ui/lib/focus-after-press.ts"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import { chatsAsBot } from "../../bots/bots.ts"
import { BridgeRequestError } from "../../bridge.ts"
import { goesBehindSwitch, switchSent } from "../../engine-pick/session-pick.ts"
import { t } from "../../i18n/index.ts"
import { AskStack } from "../../inbox/gate-asks.tsx"
import { overlayOpen, plainEscape, registerChatInterrupt } from "../../keys/esc-interrupt.ts"
import { isTouch } from "../../keys/key-hints.ts"
import { useRow } from "../../lib/every-row.ts"
import type { AppModel } from "../../model.ts"
import { openingWords } from "../../new-session/opening-session.ts"
import { askForPush } from "../../relay/web-push.ts"
import { useLinkBadges } from "../../review/link-badges.tsx"
import { useStore } from "../../store.ts"
import { AttachPicker, AttachmentThumbs, useAttachments, useFileDrop, withRefs } from "../../transcript/attachments.tsx"
import { EngineChips, ModeChip, useChatPicker } from "../../transcript/chat-tools.tsx"
import {
  answerAsk,
  headlessLive,
  liveKey,
  questionNow,
  skipOf,
  useHeadlessLive,
} from "../../transcript/headless-live.ts"
import { OutboxWaiting, type SendReply, deliver, sendError } from "../../transcript/outbox.tsx"
import { usePromptField } from "../../transcript/prompt-field.ts"
import { cancelFollowUp, putBack } from "../../transcript/queue/follow-ups.ts"
import { QueueList, reclaimQueued, useQueue } from "../../transcript/queue/queue-list.tsx"
import { deliverNow } from "../../transcript/queue/send-now.ts"
import { backInComposer } from "../../transcript/rewind/set-aside.ts"
import { UploadFailure } from "../../transcript/uploads/errors.ts"
import { toast } from "../../ui.ts"
import {
  COMPOSER_LAYER,
  ClipGlyph,
  HoldFace,
  MicFace,
  TermComposerBar,
  composerAttach,
  composerHoldInBar,
  composerMic,
} from "../../ui/chat/term-composer.tsx"
import { holdUploads, sendFromBox } from "../../unsent/box.ts"
import { LeftUnsent, typeBack } from "../../unsent/left-notice.tsx"
import { dropFailed } from "../../unsent/log.ts"
import { CtrlDictation, focusedComposer } from "../../voice/ctrl-dictation.tsx"
import { DictationButton, useVoiceHosted } from "../../voice/dictation-button.tsx"
import { type Heard, afterTake, learnFromSend } from "../../voice/learn.ts"
import { voiceTouch } from "../../voice/this-browser.ts"
import { startFailureOf } from "../failure/engine-failure.tsx"
import { type TermHandle, streamKey } from "../term-contract.ts"
import { useComposerTyping } from "./composer-typing.ts"
import { composing } from "./ime.ts"
import { InterruptedNotice } from "./interrupted-notice.tsx"
import { useLeadFocus } from "./lead-focus.ts"
import { tellQuestionMoved, useQuestionHold, wholeSelected, wroteUnder } from "./question-hold.ts"
import { QuestionMovedNotice } from "./question-moved-notice.tsx"
import { lastSent, stopTurn, useStopping } from "./stop-turn.ts"
import { draftKey, getDraft, insertDraft, leftAfterSend, setDraft, subscribeDrafts } from "./term-drafts.ts"

const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl"
const ALT_KEY = MOD_KEY === "⌘" ? "⌥" : "Alt"

export function TermComposer({
  model,
  taskId,
  tabId,
  inPackage,
  faint,
  chat = false,
  lead = false,
  terminal,
  stranded = false,
  first,
}: {
  model: AppModel
  taskId: string
  tabId: string
  inPackage?: { readonly placeholder?: string; readonly sendLabel?: string }
  faint?: boolean
  chat?: boolean
  lead?: boolean
  terminal?: TermHandle | null
  stranded?: boolean
  first?: (prompt: string) => Promise<void>
}) {
  const payload = useStore(model.tasks)
  const task = useRow(model, taskId)
  const local = task !== undefined
  const key = draftKey(taskId, tabId)
  const readDraft = () => getDraft(key)
  const text = useSyncExternalStore(subscribeDrafts, readDraft, readDraft)
  const [busy, setBusy] = useState(false)
  const [going, setGoing] = useState("")
  const stopping = useStopping(taskId, tabId)
  const acted = useRef(false)
  const stop = () => {
    acted.current = true
    void stopTurn(model, taskId, tabId, lastSent.get(key) ?? openingWords.get()[taskId] ?? "")
  }
  const turn = task?.tabStatus?.[tabId]?.kind
  const bot = chatsAsBot(task)
  useHeadlessLive(model, taskId, tabId, !chat && bot)
  const live = useStore(headlessLive)[liveKey(taskId, tabId)]
  const queue = useQueue(model, taskId, tabId, task?.tabStatus?.[tabId], live?.ask != null)
  const files = useAttachments(model, `rove.web.attach.${key}`, taskId)
  const { attachments, ready, uploading, clear } = files
  const attach = (picked: Iterable<File>) => {
    acted.current = true
    files.attach(picked)
  }
  const remove = (id: string) => {
    acted.current = true
    files.remove(id)
  }
  useEffect(() => {
    if (stranded) void reclaimQueued(model, taskId, tabId).then(queue.refresh, () => {})
  }, [stranded, model, taskId, tabId, queue.refresh])
  const field = useRef<HTMLTextAreaElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const submitting = useRef(false)
  const running = turn === "running" || live?.working === true
  const empty = text.trim() === "" && attachments.length === 0
  const interruptRef = useRef<() => boolean>(() => false)
  useEffect(() => {
    if (!chat || !local) return
    return registerChatInterrupt(() => interruptRef.current())
  }, [chat, local])
  useLeadFocus(lead && local, model.selection, taskId, field)
  const hosted = useVoiceHosted(model.client)
  const activeComposer = useStore(focusedComposer)
  const { typing, setTyping, typingEndsAfterSend } = useComposerTyping()
  const [rescued, setRescued] = useState(false)
  if (!rescued && stranded && !empty) setRescued(true)
  if (rescued && empty && activeComposer !== key) setRescued(false)
  const prompt = usePromptField({ onChange: (next) => setDraft(key, next), onEnter: () => void send() })
  const heard = useRef<Heard | null>(null)
  const pendingCaret = useRef<{ readonly at: number; readonly focus: boolean } | null>(null)
  useLayoutEffect(() => {
    const to = pendingCaret.current
    if (!to || !field.current) return
    pendingCaret.current = null
    if (to.focus) field.current.focus({ preventScroll: true })
    field.current.setSelectionRange(to.at, to.at)
  })
  useEffect(
    () => () => {
      if (focusedComposer.get() === key) focusedComposer.set(null)
    },
    [key],
  )
  useEffect(() => {
    if (empty) dropFailed(key)
  }, [empty, key])
  const picker = useChatPicker({
    model,
    task,
    on: chat && (!first || bot),
    text,
    setText: (next) => setDraft(key, next),
    field,
    refs: bot ? (first ? "only" : "first") : undefined,
    insert: ({ ref }) => ref && badges.refer(ref),
  })
  const fileDrop = useFileDrop(attach)
  const badges = useLinkBadges({
    model,
    value: text,
    onChange: (next) => setDraft(key, next),
    area: field,
    field: prompt,
    onFilePaste: fileDrop.onPaste,
    layer: COMPOSER_LAYER,
    refs: chat && bot,
  })
  const spokenUnder = useRef<string | undefined>(undefined)
  const startsTalking = () => {
    spokenUnder.current = questionNow(taskId, tabId)
  }
  const insertDictated = (spoken: string, focus = true): void => {
    acted.current = true
    const el = field.current
    const under = spokenUnder.current
    if (under !== undefined && (empty || wholeSelected(el))) wroteUnder(key, under)
    const res = insertDraft(key, spoken, el?.selectionStart ?? undefined, el?.selectionEnd ?? undefined)
    heard.current = afterTake(heard.current, res.before, res.next, res.at, res.end, res.span)
    if (el && res.next === res.before) {
      if (focus) el.focus({ preventScroll: true })
      el.setSelectionRange(res.caret, res.caret)
      return
    }
    pendingCaret.current = { at: res.caret, focus }
    setTyping(true)
  }
  const question = chat || bot ? questionNow(taskId, tabId) : undefined
  const questionHold = useQuestionHold(key, text, empty, question, field)
  const send = async (draft = text, how?: "hold" | "now"): Promise<boolean> => {
    if (submitting.current || (draft.trim() === "" && attachments.length === 0)) return false
    if (questionHold.holds()) return false
    acted.current = true
    const words = badges.expand(draft).trim()
    const own = new Set(attachments.map((a) => a.id))
    const spoken = heard.current
    const now = chat && !first
    const wipe = (): void => {
      if (!now) setDraft(key, leftAfterSend(getDraft(key), draft))
      clear(chat ? own : undefined)
    }
    let released = false
    let gone = !now
    submitting.current = true
    setBusy(true)
    if (now) {
      heard.current = null
      setDraft(key, "")
      setGoing(uploading().length > 0 ? words : "")
    }
    const held = { taskId, tabId, prompt: withRefs(words, attachments).trim() }
    /* act-ok: 3 composer send has busy */
    const uploaded = first ? () => {} : holdUploads(key, "tab.send", held, uploading())
    try {
      const prompt = withRefs(words, await ready(own)).trim()
      if (!prompt) return false
      askForPush(model.client)
      const tab = terminal && model.tabs.get()[taskId]?.find((row) => row.id === tabId)
      const direct =
        terminal &&
        tab?.kind === "engine" &&
        tab.engineAlive &&
        !tab.viewOf &&
        terminal.stream === streamKey(taskId, tabId) &&
        terminal.term.modes.bracketedPasteMode &&
        turn !== "needs-input" &&
        !payload?.gates?.some((gate) => gate.taskId === taskId && gate.status === "open")
      const terminalEngine = direct ? (tab.engineProtocol ?? task?.engine?.protocol ?? task?.engine?.id) : undefined
      if (first) {
        await first(prompt)
        wipe()
        return true
      }
      const behind = !chat && goesBehindSwitch(liveKey(taskId, tabId), running)
      if (behind) await switchSent(liveKey(taskId, tabId))
      gone = true
      const answer = chat
        ? how === "now"
          ? deliverNow(model, taskId, tabId, prompt, question)
          : deliver(model, taskId, tabId, prompt, running && !live?.ask, { hold: how === "hold", ask: question })
        : /* act-ok: 3 composer send has busy */ sendFromBox<SendReply>(model.client, key, "tab.send", {
            taskId,
            tabId,
            prompt,
            terminalEngine,
            ...(behind ? { queue: true } : {}),
            ...(!bot ? {} : question === undefined ? { aside: true } : { ask: question }),
          })
      uploaded()
      if (chat) {
        released = true
        submitting.current = false
        wipe()
        setBusy(false)
        setGoing("")
      }
      const res = await answer
      if (!res.queued && !res.delivered) {
        if (!chat) toast(t("layout.composerNotSent", { reason: res.reason ?? "" }), "error")
        return chat
      }
      if (!chat) wipe()
      if (!res.queued) lastSent.set(key, prompt)
      typingEndsAfterSend()
      if (spoken) void learnFromSend(model.client, spoken, draft)
      if (!now) heard.current = null
      return true
    } catch (err) {
      if (!released && err instanceof BridgeRequestError && err.code === "QUESTION_CHANGED") tellQuestionMoved(key)
      else if (startFailureOf(err)) void model.refreshTabsNow(taskId)
      else if (!released && !(err instanceof UploadFailure)) toast(sendError(err), "error")
      return chat && released
    } finally {
      if (!gone && draft.trim()) typeBack(key, draft)
      uploaded()
      if (!released) {
        submitting.current = false
        setBusy(false)
        setGoing("")
      }
    }
  }
  if (!local || !task) return null
  const editHeld = async (item: {
    id: string
    text: string
    at?: number
    waits?: string
    ask?: string
    followUp?: string
  }) => {
    const aside = item.waits === "aside"
    if (aside) backInComposer(model, taskId, tabId, [item])
    else if (
      item.followUp
        ? await cancelFollowUp(model, taskId, tabId, item.followUp, false, item)
        : await queue.cancel(item.id, item)
    )
      putBack(model, taskId, tabId, item.text, item.ask)
    else return
    flushSync(() => setRescued(true))
    field.current?.focus()
    if (aside) void queue.refresh()
  }
  const onEscape = (): boolean => {
    if (!empty) return false
    const skip = [...(stack.current?.querySelectorAll<HTMLElement>("[data-ask-skip]") ?? [])]
      .filter((x) => !x.closest("[aria-hidden]"))
      .at(-1)
    if (skip) skip.click()
    else if (skipOf(live?.ask) !== undefined)
      void answerAsk(model, taskId, tabId, live?.ask?.id, "deny").catch(() => {})
    else if (running && !stopping) stop()
    else return false
    return true
  }
  interruptRef.current = onEscape
  const onFiles = attach
  const talk = {
    client: model.client,
    context: () => ({ draft: getDraft(key), taskId, tabId }),
    onText: (spoken: string) => insertDictated(spoken, true),
    onRecording: (on: boolean) => on && startsTalking(),
    disabled: busy,
  }
  const ownsCtrl = activeComposer === key || (lead && activeComposer === null)
  const ctrl = (chat || inPackage !== undefined) && (
    <CtrlDictation
      client={model.client}
      scope={{ taskId, tabId }}
      draft={() => getDraft(key)}
      onStart={startsTalking}
      onText={(spoken, focus) => insertDictated(spoken, focus)}
      active={!busy && ownsCtrl}
    />
  )
  const voiceFirst = hosted === true && voiceTouch() && !typing && text === ""
  const toKeys = () => {
    flushSync(() => setTyping(true))
    field.current?.focus()
  }
  const bar = (
    <TermComposerBar
      value={text}
      placeholder={
        inPackage?.placeholder ??
        t(
          live?.ask
            ? live.ask.question
              ? "layout.composerAnswer"
              : "layout.composerApproval"
            : "layout.composerPlaceholder",
        )
      }
      inPackage={
        inPackage && {
          send: inPackage.sendLabel ? (
            <Button tone="primary" type="submit" className="m-1 flex-none" data-tp-part="composer-send" busy={busy}>
              {inPackage.sendLabel}
            </Button>
          ) : undefined,
        }
      }
      busy={busy && !chat}
      attached={
        attachments.length > 0 && (
          <AttachmentThumbs
            attachments={attachments}
            onRemove={remove}
            onRetry={files.retry}
            onOpen={files.open}
            returnFocus={field}
          />
        )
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
        <>
          {chat && <OutboxWaiting model={model} taskId={taskId} tabId={tabId} onEdit={(item) => editHeld(item)} />}
          <QueueList
            model={model}
            taskId={taskId}
            items={going ? [...queue.items, { id: "going", tabId, text: going, pending: true }] : queue.items}
            unread={queue.unread}
            onEdit={(item) => editHeld(item)}
            onRemove={(item) => void queue.cancel(item.id)}
            onNow={(item) => void queue.send(item.id)}
          />
        </>
      }
      bar={
        chat
          ? {
              start: first ? undefined : <ModeChip model={model} task={task} tabId={tabId} />,
              end: (
                <>
                  {!task.archived && <EngineChips model={model} task={task} tabId={tabId} />}
                  {!voiceFirst && (
                    <DictationButton {...talk} look={chatMic} face={(state) => <MicFace state={state} />} />
                  )}
                  {running && !empty && (
                    <SendOrStop
                      stops
                      ready={false}
                      busy={stopping}
                      sendLabel=""
                      stopLabel={t("chatbar.stop")}
                      onStop={stop}
                      animateSwaps={acted.current}
                    />
                  )}
                  <SendOrStop
                    stops={running && empty}
                    ready={!empty}
                    busy={busy || (stopping && running && empty)}
                    sendLabel={
                      running
                        ? t(bot && !live?.takesMidTurn ? "chatbar.sendOrQueueBot" : "chatbar.sendOrQueue", {
                            key: MOD_KEY,
                            now: ALT_KEY,
                          })
                        : t("chatbar.send")
                    }
                    stopLabel={t("chatbar.stop")}
                    onStop={stop}
                    animateSwaps={acted.current}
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
            look={composerHoldInBar}
            onTap={toKeys}
            idle={t("voice.holdOrType")}
            face={(state) => (
              <HoldFace state={state} idle={t("voice.holdOrType")} working={t("voice.working")} bubble />
            )}
          />
        ) : undefined
      }
      always={rescued}
      faint={faint}
      composerKey={key}
      fieldRef={field}
      onFormFocus={() => focusedComposer.set(key)}
      onFormBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && focusedComposer.get() === key) {
          focusedComposer.set(null)
        }
      }}
      onChange={(e) => {
        acted.current = true
        prompt.onChange(e)
        picker.track(e.currentTarget)
      }}
      onSelect={(e) => {
        badges.field.onSelect(e)
        picker.track(e.currentTarget)
      }}
      onScroll={badges.field.onScroll}
      layer={badges.layer}
      onKeyDown={(e) => {
        if (picker.onKeyDown(e)) return
        if (chat && plainEscape(e.nativeEvent) && !composing(e) && !overlayOpen() && onEscape()) {
          e.preventDefault()
          return
        }
        if (chat && e.key === "Enter" && (e.metaKey || e.ctrlKey) && !composing(e)) {
          e.preventDefault()
          void send(text, "hold")
        } else if (chat && e.key === "Enter" && e.altKey && !e.shiftKey && !composing(e)) {
          e.preventDefault()
          void send(text, "now")
        } else badges.field.onKeyDown(e)
      }}
      onPaste={badges.field.onPaste}
      drop={fileDrop.drop}
      dropHint={fileDrop.over ? t("layout.composerDrop") : undefined}
      onBlur={(e) => {
        picker.blur()
        if (getDraft(key) === "" && !e.currentTarget.form?.contains(e.relatedTarget as Node | null)) setTyping(false)
      }}
      onSend={() => void send()}
    />
  )
  return (
    <>
      {ctrl}
      <InterruptedNotice model={model} taskId={taskId} tabId={tabId} chat={chat} />
      <QuestionMovedNotice moved={questionHold.moved} open={!!question} />
      <LeftUnsent model={model} taskId={taskId} tabId={tabId} cue={turn} chat={chat} />
      <AskStack
        key={taskId}
        model={model}
        taskId={taskId}
        gates={first ? [] : (payload?.gates ?? [])}
        chat={chat === true}
        together={bot}
        stack={stack}
        onAnswered={() => focusAfterPress(field.current, stack.current, isTouch())}
      />
      {bar}
    </>
  )
}
