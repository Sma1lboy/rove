import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { JumpToLatest } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotHello } from "../bots/bot-hello.tsx"
import { botTab, chatsAsBot, isConversation, quietTurns } from "../bots/bots.ts"
import { mainChatOf } from "../bots/conversations/conversations.ts"
import { FileNewsRow } from "../bots/conversations/file-news-row.tsx"
import { CardHostFor, CardOpen } from "../cards/card-host.tsx"
import { byHand } from "../files/cut-short.ts"
import { t, useLocale } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openingWords } from "../new-session/opening-session.ts"
import { useSelector, useStore } from "../store.ts"
import { draftKey } from "../terminal/composer/term-drafts.ts"
import { EngineWaits } from "../terminal/failure/engine-waits.tsx"
import { toast } from "../ui.ts"
import * as s from "../ui/chat/transcript.ts"
import { liveKey } from "./headless-live.ts"
import { withoutStep } from "./live/one-row.ts"
import { ScreenTail } from "./live/screen-tail.tsx"
import { useTurnRests } from "./live/turn-rest.ts"
import { stoppingSteps } from "./live/turn.ts"
import { firstSent } from "./outbox-store.ts"
import { OpeningWords, outbox } from "./outbox.tsx"
import { useReactions } from "./reactions.ts"
import { useForks } from "./rewind/use-forks.ts"
import { BEFORE_ALL, useRewinds } from "./rewind/use-rewinds.tsx"
import { CODEX_SHOW, useEngineTab } from "./screen-chat.ts"
import { EMPTY, dayBreak, visibleEntries } from "./transcript-data.ts"
import { EntryView } from "./transcript-entry-view.tsx"
import { useEntryActs } from "./transcript-entry.ts"
import { earlierChat, hitStep, leaveEarlierChat, transcriptTarget } from "./transcript-focus.ts"
import {
  dayLabel,
  scrollToEnd,
  threadScrollHandlers,
  useThreadFollowsGrowth,
  useToolRowSeen,
} from "./transcript-follow.ts"
import { useLiveChat } from "./transcript-live.tsx"
import { type TranscriptState, useChatPending, useTranscript } from "./transcript-load.ts"
import { TaskTitlesFrom, type TranscriptShow } from "./transcript-parts.tsx"
import { showsAll, useReadingPlace } from "./transcript-place.ts"
import type { TranscriptPerspective } from "./transcript-via.tsx"

const LIVE_MS = 3000
const FALLBACK_POLL_MS = 15_000
const EDGE_PX = 80
const AWAY_PX = 400
const FLASH_MS = 2500
const NO_TEXT: ReadonlyMap<string, string> = new Map()
const NO_IMAGES: ReadonlyMap<string, readonly string[]> = new Map()
const NO_FAILED: ReadonlySet<string> = new Set()

const PLAIN: TranscriptShow = {}
const STILL: ReturnType<typeof useLiveChat> = {
  live: false,
  compacting: false,
  from: null,
  thread: null,
  status: null,
  onTool: false,
  screen: null,
  tails: new Map(),
}
const NEW_CHAT: TranscriptState = { kind: "ready", transcript: EMPTY, cursor: null, older: null }

export function TranscriptView({
  model,
  task,
  active,
  show = task.engine?.protocol === "codex" ? CODEX_SHOW : PLAIN,
  footer,
  tab,
  perspective,
}: {
  model: AppModel
  task: TaskRow
  active: boolean
  show?: TranscriptShow
  footer?: ReactNode
  tab?: string
  perspective?: TranscriptPerspective
}) {
  const locale = useLocale()
  const past = useStore(earlierChat)
  const session = !tab && past?.taskId === task.id ? past.sessionId : undefined
  const loader = useTranscript(model, task.id, active, chatsAsBot(task), tab, session)
  useChatPending(task.id, loader.state.kind === "loading")
  const { streaming } = loader
  const engineTab = useEngineTab(model, task.id)
  const wentBack = useSelector(model.tabs, (tabs) =>
    tabs[task.id]?.some((row) => row.id === (tab ?? engineTab) && row.rewinds?.length),
  )
  const sendTab = tab ?? engineTab ?? (chatsAsBot(task) ? botTab([]) : "")
  const sending = useSelector(outbox, (all) => firstSent(all[liveKey(task.id, sendTab)]))
  const opened = useSelector(openingWords, (all) => all[task.id])
  const unsentHere = useSelector(outbox, (all) =>
    all[liveKey(task.id, sendTab)]?.some((item) => item.failed !== undefined),
  )
  const sentAgain = useSelector(outbox, (all) => all[liveKey(task.id, sendTab)]?.some((item) => item.text === opened))
  const engineGone = useSelector(model.tabs, (tabs) =>
    tabs[task.id]?.some((row) => row.id === (tab ?? engineTab) && row.engineAlive === false),
  )
  const fresh = chatsAsBot(task) || wentBack
  const nothingSaid = loader.state.kind === "terminal" && loader.state.said === false
  const waits = loader.state.kind === "terminal" && !fresh ? (loader.state.asks ?? loader.state.waits) : undefined
  const exited = useSelector(model.tabs, (tabs) =>
    tabs[task.id]?.some((row) => row.id === (tab ?? engineTab) && row.engineAlive === false && row.exit !== undefined),
  )
  const opening = !waits && (task.rowStatus?.kind === "needs-input" || exited) ? undefined : opened
  const neverBegan = loader.state.kind === "terminal" && loader.state.tail.length === 0 && exited === true
  const loading = loader.state.kind === "loading"
  const wordsFirst = loading && !fresh && opening !== undefined
  const first =
    wordsFirst ||
    waits !== undefined ||
    (loader.state.kind === "terminal" &&
      !fresh &&
      (sending || unsentHere || opening !== undefined) &&
      screenChatParser(task.engine?.protocol) !== null)
  const state =
    wordsFirst || (loader.state.kind === "terminal" && (fresh || first || nothingSaid || neverBegan))
      ? NEW_CHAT
      : loader.state
  const loadedHere = useRef(false)
  if (loading) loadedHere.current = !wordsFirst
  const arrived = loadedHere.current && !loading
  const startedOver = "startedOver" in loader.state && loader.state.startedOver === true
  const [flash, setFlash] = useState<number | null>(null)
  const thread = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const lastTop = useRef(0)
  const [away, setAway] = useState(false)
  const draft = engineTab ? draftKey(task.id, engineTab) : null
  const anchor = useRef<{ height: number; top: number; first?: number } | null>(null)
  const target = useStore(transcriptTarget)

  const ready = state.kind === "ready" ? state : null
  const failed = ready?.transcript.failed ?? NO_FAILED
  const declined = ready?.transcript.declined ?? NO_FAILED
  const entries = useMemo(() => visibleEntries(ready?.transcript), [ready?.transcript])
  const reactions = useReactions(chatsAsBot(task), task.id, session ? "" : sendTab, ready?.transcript)
  const outputs = ready?.transcript.outputs ?? NO_TEXT
  const toolImages = ready?.transcript.toolImages ?? NO_IMAGES
  const ended = ready?.transcript.ended ?? NO_TEXT
  const thinking = useMemo(() => {
    const by = new Map<number, string>()
    if (!show.thinking || !ready) return by
    const quiet = quietTurns(ready.transcript.entries)
    for (const [index, thought] of ready.transcript.thoughts) {
      const owner = ready.transcript.entries.find((entry) => entry.index >= index)
      if (owner && quiet.has(owner.index)) continue
      const at = (entries.find((entry) => entry.index >= index) ?? entries.at(-1))?.index
      if (at !== undefined) by.set(at, by.has(at) ? `${by.get(at)}\n${thought.text}` : thought.text)
    }
    return by
  }, [show.thinking, ready, entries])

  const kind = task.rowStatus?.kind
  const now = useLiveChat({
    model,
    task,
    active: active && !session,
    entries,
    transcript: first ? null : (ready?.transcript ?? null),
    begins: state.kind === "loading" ? undefined : !ready?.older,
    refresh: loader.refresh,
    tab,
  })
  const {
    live,
    compacting,
    from,
    thread: liveThread,
    status: liveStatus,
    onTool,
    screen,
    tails,
    hidden,
  } = session ? STILL : now
  const settled = useMemo(
    () =>
      from !== null ? entries.filter((entry) => entry.index < from) : hidden ? withoutStep(entries, hidden) : entries,
    [entries, from, hidden],
  )

  const unsaid =
    opening !== undefined && ready !== null && !fresh && !sentAgain && !entries.some((entry) => entry.role === "user")

  const scrollTo = (index: number) => {
    const el = thread.current
    pinned.current = !!el && !ready?.older && showsAll(el)
    el?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "center" })
  }

  const { refresh } = loader
  const unread = loader.state.kind === "terminal" && engineGone !== true
  const lastCue = useRef({ taskId: task.id, active, kind, live, compacting })
  useEffect(() => {
    const prev = lastCue.current
    lastCue.current = { taskId: task.id, active, kind, live, compacting }
    if (!active || prev.taskId !== task.id) return
    if (prev.active !== active || prev.kind !== kind || prev.live !== live || prev.compacting !== compacting) {
      void refresh()
    }
  }, [active, kind, live, compacting, refresh, task.id])
  useEffect(() => {
    if (!active || !(live || unread)) return
    const timer = setInterval(() => void refresh(), streaming && !unread ? FALLBACK_POLL_MS : LIVE_MS)
    return () => clearInterval(timer)
  }, [active, live, unread, refresh, streaming])

  useLayoutEffect(() => {
    if (!session) pinned.current = true
  }, [session])
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the loaded messages change
  useLayoutEffect(() => {
    const el = thread.current
    if (!el) return
    if (anchor.current) {
      el.scrollTop = anchor.current.top + ((el.firstElementChild?.clientHeight ?? 0) - anchor.current.height)
      if (!loader.paging || entries[0]?.index !== anchor.current.first) anchor.current = null
      lastTop.current = el.scrollTop
    } else if (pinned.current) scrollToEnd(el, lastTop)
  }, [entries, screen])

  const place = useReadingPlace(
    ready ? `${task.id}/${session ?? tab ?? engineTab ?? ""}` : null,
    thread,
    pinned,
    entries.at(-1)?.index ?? -1,
    target?.taskId === task.id,
  )
  const float = useRef<HTMLDivElement>(null)
  const shown = state.kind === "ready"
  const statusSlot = useRef<HTMLDivElement>(null)
  useThreadFollowsGrowth(thread, float, pinned, shown, lastTop, statusSlot, task.id)
  const toolSeen = useToolRowSeen(thread, float, statusSlot, onTool && !!footer, shown, entries.length)

  const older = async () => {
    const el = thread.current
    if (el)
      anchor.current = { height: el.firstElementChild?.clientHeight ?? 0, top: el.scrollTop, first: entries[0]?.index }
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
    if (!target || target.taskId !== task.id || !active || state.kind === "loading" || state.kind === "error") return
    const step = hitStep(target.hit, { entries, older: !!ready?.older, fresh: loader.isFresh() })
    if (step === "older") return void older()
    if (step === "refresh") return ready && !ready.cursor ? loader.reload() : void refresh()
    transcriptTarget.set(null)
    if (step === "missing") return toast(t("transcript.hitMissing"))
    setFlash(step.show)
    scrollTo(step.show)
  }, [target, loader.state, entries, active, task.id])

  useEffect(() => {
    if (flash === null) return
    const timer = setTimeout(() => setFlash(null), FLASH_MS)
    return () => clearTimeout(timer)
  }, [flash])

  const day = chatsAsBot(task)
  const ownTab = session ? undefined : (tab ?? engineTab)
  const { rewind, rows: rewound } = useRewinds({
    model,
    taskId: task.id,
    tabId: ownTab,
    entries: settled,
    refresh,
  })
  const { fork, points } = useForks({ model, taskId: task.id, tabId: rewind && ownTab, entries: settled, live })
  const acts = useEntryActs({ draft, remembers: day, failed, declined, rewind, fork })
  const rests = useTurnRests(live)
  const historyOutlivesScreenRepaints = useMemo(() => {
    const lastUser = settled.map((entry) => entry.role).lastIndexOf("user")
    const stopping = stoppingSteps({ entries: settled, failed, declined }, !rests)
    return settled.map((entry, i) => (
      <CardOpen.Provider key={entry.index} value={i > lastUser}>
        {day && dayBreak(settled[i - 1], entry) && <p className={s.CHAT_DAY}>{dayLabel(entry.at, locale)}</p>}
        <EntryView
          model={model}
          taskId={task.id}
          entry={entry}
          failed={failed}
          declined={declined}
          outputs={outputs}
          toolImages={toolImages}
          ended={ended}
          live={live}
          tail={tails.get(entry.index) ?? 0}
          stopped={entry.tools.find((tool) => stopping.has(tool.callId))?.callId}
          thinking={thinking.get(entry.index)}
          show={show}
          flash={flash === entry.index}
          locale={locale}
          acts={acts}
          forkAt={points.get(entry.index)}
          perspective={perspective}
          reaction={reactions.get(entry.index)}
          reactor={reactions.has(entry.index) ? task.title : undefined}
        />
        {entry.fileNews && !perspective && <FileNewsRow news={entry.fileNews} />}
        {rewound.get(entry.index)}
      </CardOpen.Provider>
    ))
  }, [
    settled,
    model,
    task.id,
    failed,
    declined,
    outputs,
    toolImages,
    ended,
    live,
    rests,
    tails,
    thinking,
    show,
    flash,
    locale,
    acts,
    points,
    rewound,
    day,
    perspective,
    reactions,
    task.title,
  ])

  const early =
    state.kind === "loading" ? (
      <output className={s.CHAT_LOADING}>
        <Dots />
        <span className="sr-only">{t("transcript.loading")}</span>
      </output>
    ) : state.kind === "error" ? (
      <div className="contents">
        <div className={s.CHAT_NOTE}>
          <ErrorLine>
            {state.gone
              ? t("transcript.gone", { error: state.message })
              : t("transcript.error", { error: state.message })}
          </ErrorLine>
        </div>
        <p className={s.CHAT_NOTE}>
          <Button onClick={() => byHand(loader.reload)}>{t("transcript.retry")}</Button>
        </p>
      </div>
    ) : state.kind === "terminal" ? (
      <ScreenTail
        key={task.id}
        tail={state.tail}
        starts={state.said === undefined && !engineGone && kind !== "needs-input"}
      />
    ) : null

  const toLatest = () => {
    pinned.current = true
    scrollToEnd(thread.current, lastTop)
    place.note()
  }
  const latest = (away || place.unread) && (
    <div className={s.CHAT_JUMP}>
      <JumpToLatest label={t(place.unread ? "chatbar.newBelow" : "chatbar.latest")} onClick={toLatest} />
    </div>
  )
  const back = session && (
    <div className={footer ? `${s.CHAT_EARLIER} bg-paper` : s.CHAT_EARLIER} data-tp-part="earlier-chat">
      <span className="min-w-0 flex-1">{t("transcript.earlierShown")}</span>
      <Button onClick={() => leaveEarlierChat()}>{t("transcript.earlierBack")}</Button>
    </div>
  )
  const blank = entries.length === 0 && !screen && !first && !unsaid
  const hello = blank && !live && startedOver
  const greets = startedOver && (!isConversation(task) || (blank && !sending))
  const speaker = mainChatOf(model.tasks.get()?.tasks ?? [], task)?.label ?? task.label
  return (
    <TaskTitlesFrom model={model} taskId={task.id}>
      <CardHostFor key={task.id} model={model} task={task} tabId={engineTab}>
        <div
          className={s.CHAT}
          data-tp-part="transcript"
          data-live={live || undefined}
          data-bot={chatsAsBot(task) || undefined}
          aria-busy={state.kind === "loading" || undefined}
        >
          {early ?? (
            <div
              ref={thread}
              className={`${footer ? s.CHAT_THREAD_WIDE : s.CHAT_THREAD} ${arrived ? s.CHAT_ARRIVED : ""} ${loader.paged ? s.CHAT_THREAD_END : ""}`}
              data-tp-part="transcript-thread"
              data-quote-to={draft ?? undefined}
              {...threadScrollHandlers({
                pinned,
                lastTop,
                touchY,
                edge: EDGE_PX,
                away: AWAY_PX,
                setAway,
                note: place.note,
                canOlder,
                older: () => void older(),
              })}
            >
              <div className={s.CHAT_THREAD_ROWS}>
                {ready?.older && (
                  <p className={s.CHAT_NOTE}>
                    <Button onClick={() => void older()} disabled={loader.paging}>
                      {t("transcript.older")}
                    </Button>
                  </p>
                )}
                {greets && !ready?.older && entries.find((e) => e.role !== "system")?.role !== "assistant" ? (
                  <BotHello name={speaker} typed={hello} />
                ) : (
                  blank &&
                  !sending &&
                  !liveStatus && <p className={s.CHAT_NOTE}>{t(live ? "transcript.started" : "transcript.empty")}</p>
                )}
                {rewound.get(BEFORE_ALL)}
                {historyOutlivesScreenRepaints}
                {unsaid && <OpeningWords model={model} taskId={task.id} text={opening} />}
                {waits ? (
                  <EngineWaits model={model} task={task} tabId={sendTab || "tab-1"} waits={waits} />
                ) : (
                  liveThread
                )}
              </div>
            </div>
          )}
          {footer ? (
            <div ref={float} className={s.CHAT_FLOAT}>
              {!early && latest}
              {!early && !waits && liveStatus && (
                <div ref={statusSlot} data-tool-seen={toolSeen || undefined} className={s.CHAT_FLOAT_STATUS}>
                  {liveStatus}
                </div>
              )}
              {back}
              {footer}
            </div>
          ) : (
            <>
              {latest}
              {back}
              {!waits && liveStatus && <div className={s.CHAT_BAR_STATUS}>{liveStatus}</div>}
            </>
          )}
        </div>
      </CardHostFor>
    </TaskTitlesFrom>
  )
}
