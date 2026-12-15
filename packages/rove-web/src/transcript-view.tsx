import { IconArrowBackUp, IconCopy } from "@tabler/icons-react"
import { type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotHello, flyFromComposer } from "./bot-hello.tsx"
import { isBot } from "./bots.ts"
import { CardHostFor, CardOpen } from "./cards/card-host.tsx"
import { replyQuote } from "./chat-picker.ts"
import { ReplyMarkdown, typedFrom } from "./decode-text.tsx"
import { failedLine } from "./failed-turn.tsx"
import { t, useLocale } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { flies } from "./outbox.tsx"
import { CODEX_SHOW, useEngineTab } from "./screen-chat.ts"
import { useStore } from "./store.ts"
import { appendAndFocus, draftKey } from "./term-drafts.ts"
import { askedAnswers } from "./tool-results.ts"
import {
  EMPTY,
  type Entry,
  type ToolLine,
  dayBreak,
  entryCopyText,
  hitIsOlder,
  locateHit,
  splitImageRefs,
  visibleEntries,
} from "./transcript-data.ts"
import { transcriptTarget } from "./transcript-focus.ts"
import { dayLabel, staysPinned, useThreadFollowsGrowth } from "./transcript-follow.ts"
import { ImageRef } from "./transcript-image.tsx"
import { useLiveChat } from "./transcript-live.tsx"
import { type TranscriptState, useChatPending, useTranscript } from "./transcript-load.ts"
import {
  CompactionRow,
  NoticeRow,
  TaskTitlesFrom,
  Thinking,
  ToolRow,
  ToolsFold,
  type TranscriptShow,
} from "./transcript-parts.tsx"
import { useReadingPlace } from "./transcript-place.ts"
import { FileThumbs, SentReplies, ViaLabel } from "./transcript-via.tsx"
import { menu, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { JumpToLatest } from "./ui/chat-composer.tsx"
import { Dots } from "./ui/dots.tsx"
import * as s from "./ui/transcript.ts"
import { clock } from "./when.ts"

const LIVE_MS = 3000
const FALLBACK_POLL_MS = 15_000
const EDGE_PX = 80
const AWAY_PX = 400
const FLASH_MS = 2500
const NO_TEXT: ReadonlyMap<string, string> = new Map()
const NO_IMAGES: ReadonlyMap<string, readonly string[]> = new Map()
const NO_FAILED: ReadonlySet<string> = new Set()

const timeOf = (at: string): string => (Number.isNaN(Date.parse(at)) ? "" : clock(at))

const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]$/

function EntryView(props: {
  model: AppModel
  entry: Entry
  failed: ReadonlySet<string>
  declined: ReadonlySet<string>
  outputs: ReadonlyMap<string, string>
  toolImages: ReadonlyMap<string, readonly string[]>
  ended: ReadonlyMap<string, string>
  live: boolean
  thinking?: string
  show: TranscriptShow
  flash: boolean
  onCopy: () => void
  onQuote?: () => void
  onMenu?: (e: MouseEvent) => void
}) {
  const { entry } = props
  const said = useMemo(() => splitImageRefs(entry.text), [entry.text])
  const fresh = useRef(flies(entry)).current
  const typing = useRef(
    entry.role === "assistant" && (typedFrom(said.text) ?? said.text.length) < said.text.length,
  ).current
  const images = [...new Set([...said.images, ...(entry.images ?? [])])]
  const hasSaid = said.text !== "" || images.length > 0 || !!entry.files
  const sent = entry.tools.filter((tool) => tool.reply && !props.failed.has(tool.callId))
  const answered = entry.tools.filter(
    (tool) => !props.failed.has(tool.callId) && askedAnswers(props.outputs.get(tool.callId)).length > 0,
  )
  const steps = entry.tools.filter((tool) => !sent.includes(tool) && !answered.includes(tool))
  const row = (tool: ToolLine, i: number) => {
    const began = Date.parse(tool.at ?? entry.at)
    const ended = Date.parse(props.ended.get(tool.callId) ?? "")
    return (
      <ToolRow
        key={i}
        tool={tool}
        failed={props.failed.has(tool.callId)}
        declined={props.declined.has(tool.callId)}
        output={props.outputs.get(tool.callId)}
        ran={ended >= began ? ended - began : undefined}
        began={began}
        running={props.live && !props.ended.has(tool.callId) && !props.outputs.has(tool.callId)}
        show={props.show}
        className={steps.length === 1 && hasSaid ? s.CHAT_ROW_AFTER_SAID : undefined}
      />
    )
  }
  const lines = steps.map(row)
  const shots = [...new Set(entry.tools.flatMap((tool) => props.toolImages.get(tool.callId) ?? []))]
  const bad = steps.filter((tool) => props.failed.has(tool.callId) && !props.declined.has(tool.callId)).length
  const other = entry.via && !entry.via.owner
  if (entry.compaction) return <CompactionRow entry={entry} flash={props.flash} when={timeOf(entry.at)} />
  if (entry.notice) return <NoticeRow entry={entry} flash={props.flash} when={timeOf(entry.at)} />
  const lost = failedLine(entry)
  if (lost) return lost
  if (entry.interrupted || (entry.role === "user" && INTERRUPTED.test(entry.text)))
    return (
      <p className={s.CHAT_INTERRUPTED} data-index={entry.index} data-tp-part="interrupted">
        {t("transcript.interrupted")}
      </p>
    )
  return (
    <article
      className={s.chatTurnClass({ ...props, role: other ? "other" : entry.role })}
      data-index={entry.index}
      data-tp-part="entry"
      data-role={entry.role}
      data-lead={!hasSaid && (steps.length > 0 || sent.length === 0) ? "tool" : undefined}
      onContextMenu={props.onMenu}
    >
      {props.thinking && <Thinking text={props.thinking} />}
      {entry.role === "system" && (
        <span className={s.chatWho(entry.role)} data-tp-part="entry-who">
          {t("transcript.system")}
        </span>
      )}
      {entry.via && <ViaLabel via={entry.via} />}
      {hasSaid && (
        <div ref={fresh ? flyFromComposer : undefined} className={s.chatSaidClass(other ? "other" : entry.role, fresh)}>
          {said.text !== "" && (
            <div data-tp-part="entry-text">
              <ReplyMarkdown typing={typing} cards={entry.role === "assistant"} source={said.text} />
            </div>
          )}
          {images.length > 0 && (
            <div className={s.CHAT_IMAGES}>
              {images.map((path) => (
                <ImageRef key={path} model={props.model} path={path} />
              ))}
            </div>
          )}
          {entry.files && <FileThumbs paths={entry.files} />}
        </div>
      )}
      {steps.length > 1 ? (
        <ToolsFold
          count={steps.length}
          bad={bad}
          open={props.show.open}
          className={hasSaid ? s.CHAT_ROW_AFTER_SAID : s.CHAT_ROW_STEP}
        >
          {lines}
        </ToolsFold>
      ) : (
        lines
      )}
      {answered.map((tool, i) => row(tool, steps.length + i))}
      {sent.length > 0 && <SentReplies sent={sent} said={said.text} />}
      {shots.length > 0 && (
        <div className={s.CHAT_IMAGES} data-tp-part="tool-images">
          {shots.map((path) => (
            <ImageRef key={path} model={props.model} path={path} />
          ))}
        </div>
      )}
      {(said.text !== "" || sent.length > 0) && entry.role !== "user" && (
        <footer className={s.CHAT_FOOT} data-tp-part="entry-head">
          <Button
            variant="icon"
            aria-label={t("transcript.copy")}
            title={`${t("transcript.copy")} · ${timeOf(entry.at)}`}
            data-tp-part="entry-copy"
            onClick={props.onCopy}
          >
            <IconCopy aria-hidden="true" />
          </Button>
          {props.onQuote && (
            <Button
              variant="icon"
              aria-label={t("chatbar.quote")}
              title={t("chatbar.quote")}
              data-tp-part="entry-quote"
              onClick={props.onQuote}
            >
              <IconArrowBackUp aria-hidden="true" />
            </Button>
          )}
        </footer>
      )}
    </article>
  )
}

const PLAIN: TranscriptShow = {}
const NEW_CHAT: TranscriptState = { kind: "ready", transcript: EMPTY, cursor: null, older: null }

export function TranscriptView({
  model,
  task,
  active,
  show = task.engine?.protocol === "codex" ? CODEX_SHOW : PLAIN,
  footer,
}: {
  model: AppModel
  task: TaskRow
  active: boolean
  show?: TranscriptShow
  footer?: ReactNode
}) {
  const locale = useLocale()
  const loader = useTranscript(model, task.id, active, isBot(task))
  useChatPending(task.id, loader.state.kind === "loading")
  const loadedHere = useRef(loader.state.kind === "loading")
  if (loader.state.kind === "loading") loadedHere.current = true
  const arrived = loadedHere.current && loader.state.kind !== "loading"
  const { streaming } = loader
  const state = loader.state.kind === "terminal" && isBot(task) ? NEW_CHAT : loader.state
  const startedOver = "startedOver" in loader.state && loader.state.startedOver === true
  const [flash, setFlash] = useState<number | null>(null)
  const thread = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const lastTop = useRef(0)
  const [away, setAway] = useState(false)
  const engineTab = useEngineTab(model, task.id)
  const draft = engineTab ? draftKey(task.id, engineTab) : null
  const anchor = useRef<{ height: number; top: number } | null>(null)
  const target = useStore(transcriptTarget)

  const ready = state.kind === "ready" ? state : null
  const failed = ready?.transcript.failed ?? NO_FAILED
  const declined = ready?.transcript.declined ?? NO_FAILED
  const entries = useMemo(() => visibleEntries(ready?.transcript), [ready?.transcript])
  const outputs = ready?.transcript.outputs ?? NO_TEXT
  const toolImages = ready?.transcript.toolImages ?? NO_IMAGES
  const ended = ready?.transcript.ended ?? NO_TEXT
  const thinking = useMemo(() => {
    const by = new Map<number, string>()
    if (!show.thinking || !ready) return by
    for (const [index, thought] of ready.transcript.thoughts) {
      const at = (entries.find((entry) => entry.index >= index) ?? entries.at(-1))?.index
      if (at !== undefined) by.set(at, by.has(at) ? `${by.get(at)}\n${thought.text}` : thought.text)
    }
    return by
  }, [show.thinking, ready, entries])

  const kind = task.rowStatus?.kind
  const {
    live,
    compacting,
    from,
    thread: liveThread,
    status: liveStatus,
    screen,
  } = useLiveChat({
    model,
    task,
    active,
    entries,
    transcript: ready?.transcript ?? null,
    refresh: loader.refresh,
  })
  const settled = useMemo(
    () => (from === null ? entries : entries.filter((entry) => entry.index < from)),
    [entries, from],
  )

  const scrollTo = (index: number) => {
    pinned.current = false
    thread.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "center" })
  }

  const { refresh } = loader
  // biome-ignore lint/correctness/useExhaustiveDependencies: a status change is the cue to read again
  useEffect(() => {
    if (active) void refresh()
  }, [active, kind, live, compacting, refresh])
  useEffect(() => {
    if (!active || !live) return
    const timer = setInterval(() => void refresh(), streaming ? FALLBACK_POLL_MS : LIVE_MS)
    return () => clearInterval(timer)
  }, [active, live, refresh, streaming])

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the loaded messages change
  useLayoutEffect(() => {
    const el = thread.current
    if (!el) return
    if (anchor.current) {
      el.scrollTop = anchor.current.top + ((el.firstElementChild?.clientHeight ?? 0) - anchor.current.height)
      anchor.current = null
    } else if (pinned.current) el.scrollTop = el.scrollHeight
  }, [entries, screen])

  const place = useReadingPlace(
    isBot(task) && footer && ready ? `${task.id}/${engineTab}` : null,
    thread,
    pinned,
    entries.at(-1)?.index ?? -1,
    target?.taskId === task.id,
  )
  const float = useRef<HTMLDivElement>(null)
  const shown = state.kind === "ready"
  useThreadFollowsGrowth(thread, float, pinned, shown)

  const older = async () => {
    const el = thread.current
    if (el) anchor.current = { height: el.firstElementChild?.clientHeight ?? 0, top: el.scrollTop }
    await loader.loadOlder()
  }
  const canOlder = !!ready?.older && !loader.paging
  const touchY = useRef(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `older` is a fresh closure each render
  useEffect(() => {
    const el = thread.current
    if (!active || !canOlder || !el || el.clientHeight === 0) return
    if (el.scrollHeight < el.clientHeight * 2) void older()
  }, [active, canOlder, entries])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `older` and `scrollTo` are fresh closures each render; the request and what has loaded are the cues
  useEffect(() => {
    if (!target || target.taskId !== task.id || !ready || !active) return
    const index = locateHit(entries, target.hit)
    if (index !== null) {
      setFlash(index)
      scrollTo(index)
      transcriptTarget.set(null)
    } else if (ready.older && hitIsOlder(entries, target.hit)) {
      void older()
    } else transcriptTarget.set(null)
  }, [target, ready, entries, active, task.id])

  useEffect(() => {
    if (flash === null) return
    const timer = setTimeout(() => setFlash(null), FLASH_MS)
    return () => clearTimeout(timer)
  }, [flash])

  const historyOutlivesScreenRepaints = useMemo(() => {
    const draftIn = (text: string | null) => draft && text && appendAndFocus(draft, text)
    const said = (entry: Entry) => entryCopyText(entry, failed, declined).trim()
    const quote = (entry: Entry) => draftIn(replyQuote(said(entry)))
    const copy = (entry: Entry) =>
      void navigator.clipboard.writeText(entryCopyText(entry, failed, declined)).then(
        () => toast(t("transcript.copied")),
        () => toast(t("menu.copyFailed"), "error"),
      )
    const day = isBot(task)
    const openMenu = (e: MouseEvent, entry: Entry) => {
      if (!said(entry) || window.getSelection()?.toString()) return
      e.preventDefault()
      const remember = () => draftIn(t("transcript.rememberDraft", { text: said(entry) }))
      const items = [
        { label: t("transcript.copy"), run: () => copy(entry) },
        { label: t("chatbar.quote"), run: () => quote(entry) },
        { label: t("transcript.remember"), run: remember },
      ]
      menu.set({ x: e.clientX, y: e.clientY, target: e.currentTarget as HTMLElement, items })
    }
    const lastUser = settled.map((entry) => entry.role).lastIndexOf("user")
    return settled.map((entry, i) => (
      <CardOpen.Provider key={entry.index} value={i > lastUser}>
        {day && dayBreak(settled[i - 1], entry) && <p className={s.CHAT_DAY}>{dayLabel(entry.at, locale)}</p>}
        <EntryView
          model={model}
          entry={entry}
          failed={failed}
          declined={declined}
          outputs={outputs}
          toolImages={toolImages}
          ended={ended}
          live={live}
          thinking={thinking.get(entry.index)}
          show={show}
          flash={flash === entry.index}
          onCopy={() => copy(entry)}
          onQuote={draft ? () => quote(entry) : undefined}
          onMenu={day && draft ? (e) => openMenu(e, entry) : undefined}
        />
      </CardOpen.Provider>
    ))
  }, [settled, model, failed, declined, outputs, toolImages, ended, live, thinking, show, flash, locale, draft, task])

  const early =
    state.kind === "loading" ? (
      <output className={s.CHAT_LOADING}>
        <Dots />
        <span className="sr-only">{t("transcript.loading")}</span>
      </output>
    ) : state.kind === "error" ? (
      <div className="contents">
        <p className={`${s.CHAT_NOTE} text-error`}>
          {state.gone
            ? t("transcript.gone", { error: state.message })
            : t("transcript.error", { error: state.message })}
        </p>
        <p className={s.CHAT_NOTE}>
          <Button onClick={loader.reload}>{t("transcript.retry")}</Button>
        </p>
      </div>
    ) : state.kind === "terminal" ? (
      <div className="contents">
        <p className={s.CHAT_NOTE}>{t("transcript.noHistory")}</p>
        <pre className={`${s.CHAT_TAIL} min-h-0 flex-1 overflow-y-auto`}>{state.tail.join("\n")}</pre>
      </div>
    ) : null

  const toLatest = () => {
    pinned.current = true
    thread.current?.scrollTo(0, thread.current.scrollHeight)
    place.note()
  }
  const latest = (away || place.unread) && (
    <JumpToLatest label={t(place.unread ? "chatbar.newBelow" : "chatbar.latest")} onClick={toLatest} />
  )
  const blank = entries.length === 0 && !screen
  const hello = blank && !live && startedOver
  return (
    <TaskTitlesFrom model={model} taskId={task.id}>
      <CardHostFor key={isBot(task) ? draft : null} model={model} task={task} tabId={engineTab}>
        <div
          className={s.CHAT}
          data-tp-part="transcript"
          data-live={live || undefined}
          data-bot={isBot(task) || undefined}
          aria-busy={state.kind === "loading" || undefined}
        >
          {early ?? (
            <div
              ref={thread}
              className={`${footer ? s.CHAT_THREAD_WIDE : s.CHAT_THREAD} ${arrived ? s.CHAT_ARRIVED : ""} ${loader.paged ? s.CHAT_THREAD_END : ""}`}
              data-tp-part="transcript-thread"
              onScroll={(e) => {
                const el = e.currentTarget
                const below = el.scrollHeight - el.scrollTop - el.clientHeight
                pinned.current = staysPinned(el, pinned.current, lastTop.current, EDGE_PX)
                lastTop.current = el.scrollTop
                setAway(below > AWAY_PX)
                place.note()
                if (el.scrollTop < EDGE_PX && canOlder) void older()
              }}
              onWheel={(e) => {
                if (e.deltaY < 0 && e.currentTarget.scrollTop === 0 && canOlder) void older()
              }}
              onTouchStart={(e) => {
                touchY.current = e.touches[0]?.clientY ?? 0
              }}
              onTouchMove={(e) => {
                const pull = (e.touches[0]?.clientY ?? 0) - touchY.current
                if (pull > 24 && e.currentTarget.scrollTop === 0 && canOlder) void older()
              }}
            >
              <div className={s.CHAT_THREAD_ROWS}>
                {ready?.older && (
                  <p className={s.CHAT_NOTE}>
                    <Button onClick={() => void older()} disabled={loader.paging}>
                      {t("transcript.older")}
                    </Button>
                  </p>
                )}
                {startedOver && !ready?.older && entries.find((e) => e.role !== "system")?.role !== "assistant" ? (
                  <BotHello typed={hello} />
                ) : (
                  blank && <p className={s.CHAT_NOTE}>{t("transcript.empty")}</p>
                )}
                {historyOutlivesScreenRepaints}
                {liveThread}
              </div>
            </div>
          )}
          {footer ? (
            <div ref={float} className={hello && !early ? s.CHAT_FLOAT_IN : s.CHAT_FLOAT}>
              {!early && latest}
              {!early && liveStatus && <div className={s.CHAT_FLOAT_STATUS}>{liveStatus}</div>}
              {footer}
            </div>
          ) : (
            <>
              {latest && <div className={s.CHAT_JUMP}>{latest}</div>}
              {liveStatus && <div className={s.CHAT_BAR_STATUS}>{liveStatus}</div>}
            </>
          )}
        </div>
      </CardHostFor>
    </TaskTitlesFrom>
  )
}
