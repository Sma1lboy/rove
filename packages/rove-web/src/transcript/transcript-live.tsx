import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import type { ReactNode } from "react"
import { useCallback, useEffect, useMemo, useRef } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { botTab, chatsAsBot } from "../bots/bots.ts"
import { locale, t, useLocale } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { openingWords } from "../new-session/opening-session.ts"
import { useSelector, useStore } from "../store.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { toast } from "../ui.ts"
import { ChatRow } from "../ui/chat/transcript-row.tsx"
import * as s from "../ui/chat/transcript.ts"
import { TypedMarkdown } from "./decode-text.tsx"
import { FailedTurn } from "./failed-turn.tsx"
import {
  answerAsk,
  doing,
  liveKey,
  skipOf,
  turnProgress,
  unsettled,
  unwritten,
  useHeadlessLive,
} from "./headless-live.ts"
import { CardGone, useCardPress } from "./live/card-press.ts"
import { liveTail, withoutSending, withoutWaiting } from "./live/live-tail.ts"
import { useOneRow } from "./live/one-row.ts"
import { useOpeningLine } from "./live/opening-line.ts"
import { askAnswered, labelTool, stepBrief } from "./live/step-brief.ts"
import { useStepWords } from "./live/step-words.ts"
import { TurnStatus } from "./live/turn-status.tsx"
import { listedPlan, planText, runningTool, runningTurn, screenSign } from "./live/turn.ts"
import { waitsInRow } from "./outbox-store.ts"
import { Outbox, SentFollowUps, outbox } from "./outbox.tsx"
import { ScreenBlocks } from "./screen-chat-view.tsx"
import { noteDetails, screenIsLive, useEngineTab, useScreenChat } from "./screen-chat.ts"
import { type Entry, type ToolLine, type Transcript, dayBreak } from "./transcript-data.ts"
import { dayLabel } from "./transcript-follow.ts"
import { ToolRow, type TranscriptShow } from "./transcript-parts.tsx"

const NOTE_SHOW: TranscriptShow = { output: true, edits: true }
const NO_BLOCKS: readonly ScreenBlock[] = []
const NO_TAILS: ReadonlyMap<number, number> = new Map()

function buildNoteDetails(
  steps: ReturnType<typeof noteDetails> | undefined,
  transcript: Transcript | null,
): Map<number, ReactNode> {
  const out = new Map<number, ReactNode>()
  if (!steps || !transcript) return out
  for (const [at, detail] of steps) {
    if (detail.tools.length === 0 && detail.thoughts.length === 0) continue
    out.set(
      at,
      <>
        {detail.thoughts.map((text) => (
          <p key={text} className={s.LIVE_THOUGHT}>
            {text}
          </p>
        ))}
        {detail.tools.map((tool) => (
          <ToolRow
            key={tool.callId}
            tool={tool}
            failed={transcript.failed.has(tool.callId)}
            declined={transcript.declined.has(tool.callId)}
            output={transcript.outputs.get(tool.callId)}
            show={NOTE_SHOW}
          />
        ))}
      </>,
    )
  }
  return out
}

function buildHeadlessResult(o: {
  model: AppModel
  task: TaskRow
  engineTab: string
  headless: NonNullable<ReturnType<typeof useHeadlessLive>>
  entries: readonly Entry[]
  details: Map<number, ReactNode>
  compacting: boolean
  status: ReactNode
  running: ToolLine | undefined
  savedError: string | undefined
  refresh?: () => Promise<void>
  tails: ReadonlyMap<number, number>
}) {
  const { model, task, engineTab, headless, entries, details, compacting, savedError } = o
  const toolId = headless.toolId
  const running =
    toolId &&
    headless.tool &&
    !o.running &&
    !entries.slice(-12).some((entry) => entry.tools.some((tool) => tool.callId === toolId))
      ? labelTool(headless.tool, toolId)
      : null
  const settledText = unsettled(headless, entries)
  const liveText = unwritten(headless, entries, turnProgress.get()[liveKey(task.id, engineTab)]?.progress?.startedAt)
  const at = new Date(turnProgress.get()[liveKey(task.id, engineTab)]?.progress?.startedAt ?? Date.now()).toISOString()
  const day = chatsAsBot(task) && dayBreak(entries.at(-1), { role: "assistant", at })
  const texts = [
    ...(settledText !== "" ? [{ key: "unsettled", text: settledText }] : []),
    ...(liveText !== "" ? [{ key: "live", text: liveText }] : []),
  ]
  return {
    live: headless.working || compacting || headless.ask !== null,
    compacting,
    screen: texts.length > 0 || compacting || running || headless.ask || headless.error ? headless : null,
    from: null,
    thread: (
      <>
        <Outbox
          model={model}
          taskId={task.id}
          tabId={engineTab}
          entries={entries}
          refresh={o.refresh}
          working={headless.working}
          idle={!headless.working && !compacting && !headless.ask}
          ask={headless.ask?.id}
        />
        {day && texts.length > 0 && <p className={s.CHAT_DAY}>{dayLabel(at, locale.get())}</p>}
        {texts.map((item) => (
          <article
            key={item.key}
            className={s.chatTurnClass({ flash: false, role: "assistant" })}
            data-tp-part="live-text"
          >
            <div className={s.CHAT_SAID}>
              <TypedMarkdown cards source={item.text} fromStart={headless.working} />
            </div>
          </article>
        ))}
        {running && !headless.ask?.question && (
          <ToolRow
            key={running.callId}
            tool={running}
            failed={false}
            running
            plain
            output={headless.output}
            show={NOTE_SHOW}
          />
        )}
        <SentFollowUps model={model} taskId={task.id} tabId={engineTab} live={headless} entries={entries} />
        {headless.error && !headless.working && !headless.ask && (
          <FailedTurn
            model={model}
            task={task}
            tabId={engineTab}
            error={headless.error}
            failure={headless.failure}
            shown={headless.error === savedError}
            entries={entries}
          />
        )}
        {compacting && (
          <ChatRow as="output" lead="running" className={s.CHAT_COMPACTING} data-tp-part="compacting">
            <span className={s.CHAT_TOOL_TEXT_RUNNING}>{t("transcript.compacting")}</span>
          </ChatRow>
        )}
        <ScreenBlocks
          blocks={NO_BLOCKS}
          details={details}
          menu={
            headless.ask && {
              id: headless.ask.id,
              title: headless.ask.title,
              question: headless.ask.question,
              tabs: headless.ask.steps?.map((step, i) => ({ ...step, keys: `step:${i}` })),
              body: headless.ask.body,
              options: headless.ask.options.map((option) => ({ ...option, keys: option.key })),
            }
          }
          skip={skipOf(headless.ask)}
          onAnswer={(key) => answerAsk(model, task.id, engineTab, headless.ask?.id, key)}
        />
      </>
    ),
    status: (headless.working || compacting) && !headless.ask && o.status,
    onTool: !compacting && !!(o.running ?? headless.tool),
    tails: o.tails,
  }
}

export function useLiveChat(o: {
  model: AppModel
  task: TaskRow
  active: boolean
  entries: readonly Entry[]
  transcript: Transcript | null
  begins?: boolean | undefined
  refresh?: () => Promise<void>
  tab?: string
}): {
  live: boolean
  compacting: boolean
  from: number | null
  thread: ReactNode
  status: ReactNode
  onTool: boolean
  screen: object | null
  tails: ReadonlyMap<number, number>
  hidden?: string | undefined
} {
  const { model, task, entries, transcript } = o
  const locale = useLocale()
  const kind = task.rowStatus?.kind
  const shown = useEngineTab(model, task.id)
  const engineTab = o.tab ?? shown
  const sendTab = engineTab ?? (chatsAsBot(task) ? botTab([]) : null)
  const tab = useSelector(model.tabs, (all) => all[task.id]?.find((row) => row.id === sendTab))
  const updating = tab?.updating
  const headless = useHeadlessLive(model, task.id, engineTab, o.active)
  const screen = useScreenChat(
    model,
    task.id,
    engineTab,
    task.engine?.protocol,
    o.active && transcript !== null && !headless && !updating,
  )
  const pressCard = useCardPress({
    client: model.client,
    stream: engineTab ? streamKey(task.id, engineTab) : null,
    protocol: task.engine?.protocol,
    menu: screen?.menu ?? null,
  })
  const live = screen ? screenIsLive(screen) || screen.settling === true : kind === "running" || kind === "needs-input"
  const unsent = useStore(outbox)[liveKey(task.id, sendTab ?? "")]
  const opened = useSelector(openingWords, (all) => all[task.id])
  const finished = useRef({ chat: "", at: -1 })
  const here = liveKey(task.id, engineTab ?? "")
  if (finished.current.chat !== here) finished.current = { chat: here, at: -1 }
  const latest = entries.at(-1)
  const unanswered = latest?.role === "user" && !latest.interrupted
  if (screen && !live && !unanswered && !runningTool(runningTurn(entries), transcript))
    finished.current.at = latest?.index ?? -1
  const done = headless ? -1 : finished.current.at
  const whole = useMemo(() => {
    if (!screen || !live) return null
    const tail = liveTail(entries, screen.blocks, task.engine?.protocol === "codex", done)
    const waiting = unsent?.filter(waitsInRow).map((item) => item.text) ?? []
    const sending = unsent?.filter((item) => !item.waits || item.sending).map((item) => item.text) ?? []
    return withoutSending(withoutWaiting(tail, waiting), opened === undefined ? sending : [...sending, opened])
  }, [screen, live, entries, unsent, opened, done, task.engine?.protocol])
  const compacting = headless?.compacting === true
  const readsScreen = screenChatParser(task.engine?.protocol) !== null
  const terminalBusy =
    readsScreen && screen ? screen.working : engineTab !== undefined && task.tabStatus?.[engineTab]?.kind === "running"
  const busy = headless ? (headless.working || compacting) && !headless.ask : terminalBusy
  const turn = useMemo(
    () => (busy ? runningTurn(entries.filter((entry) => entry.index > done)) : null),
    [busy, entries, done],
  )
  const open = turn ? runningTool(turn, transcript) : undefined
  const labelsKey = useSelector(model.tasks, (rows) =>
    turn?.tools.length
      ? (rows?.tasks
          .map((row) => `${row.id}:${row.label}`)
          .sort()
          .join("|") ?? "")
      : "",
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: session names and the language are the cues
  const titleOf = useCallback(
    (id: string) => model.tasks.get()?.tasks.find((row) => row.id === id)?.label,
    [model, labelsKey, locale],
  )
  const chat = liveKey(task.id, engineTab ?? "")
  const row = useOneRow({ chat, tail: whole, screen: screen?.blocks, entries, transcript, titleOf })
  const { tail } = row
  const steps = useMemo(
    () => (tail && transcript ? noteDetails(transcript.entries, transcript.thoughts, tail.blocks) : undefined),
    [tail, transcript],
  )
  const details = useMemo(() => buildNoteDetails(steps, transcript), [steps, transcript])
  const last = turn?.tools.filter((tool) => tool !== open).at(-1)
  const lineOf = useCallback(
    (tool: ToolLine | undefined, running: boolean) => tool && stepBrief(tool, titleOf, running),
    [titleOf],
  )
  const onScreen = tail?.blocks.at(-1)
  const drawn = onScreen?.kind === "tool" && onScreen.state === "running" ? onScreen : undefined
  const words = useStepWords(chat, { blocks: tail?.blocks ?? NO_BLOCKS, saved: open, steps, titleOf })
  const openStep = useMemo(
    () => lineOf(open, true) ?? (headless?.tool ? lineOf(labelTool(headless.tool), true) : undefined),
    [lineOf, open, headless?.tool],
  )
  const answered = openStep?.asks === true && askAnswered(screen?.menu, tail?.blocks)
  const runningStep =
    drawn && (answered || !openStep?.asks)
      ? (words.get((tail?.blocks.length ?? 0) - 1) ?? undefined)
      : answered
        ? undefined
        : openStep
  const runningLine = runningStep?.line
  const lastLine = useMemo(() => lineOf(last, false), [lineOf, last])
  const lastStep = answered || lastLine?.asks ? undefined : lastLine
  const asks = runningStep?.asks === true
  const hidden = row.hidden ?? (screen?.menu?.question && openStep?.asks ? open?.callId : undefined)
  const askedAt = asks ? Date.parse(open?.at ?? "") : Number.NaN
  const plan = useMemo(() => turn && listedPlan(transcript, turn), [transcript, turn])
  const writing = headless ? headless.text !== "" : onScreen?.kind === "text" && onScreen.partial === true
  const step = compacting ? t("transcript.compacting") : (runningLine ?? (writing ? t("bots.writing") : null))
  const unsaid =
    chatsAsBot(task) &&
    !writing &&
    !compacting &&
    entries.every((entry) => entry.role !== "user" && !(entry.role === "assistant" && entry.text))
  const opening = useOpeningLine(model, task, entries)
  const status =
    !busy && opening ? (
      <TurnStatus key={chat} live={chat} since={opening.since} running={opening.text} />
    ) : !busy || (unsaid && o.begins === undefined) ? (
      false
    ) : unsaid && o.begins ? (
      <ChatRow as="output" lead="running" data-tp-part="live-status">
        <span className={s.CHAT_TOOL_TEXT_RUNNING}>{t("bots.gettingReady")}</span>
      </ChatRow>
    ) : (
      <TurnStatus
        key={chat}
        live={chat}
        since={compacting ? undefined : Number.isNaN(askedAt) ? turn?.since : askedAt}
        asks={asks}
        compacting={compacting}
        running={runningLine}
        last={lastStep?.line}
        file={(runningStep ?? lastStep)?.file}
        writing={writing}
        plan={plan ? planText(plan) : undefined}
        sign={screen ? screenSign(screen, turn?.tools.length ?? 0) : undefined}
      />
    )
  const said = headless !== null && busy
  useEffect(() => {
    if (said ? step === null : !(task.id in doing.get())) return
    const { [task.id]: _old, ...rest } = doing.get()
    doing.set(said && step ? { ...rest, [task.id]: step } : rest)
  }, [said, step, task.id])
  const lastEntry = entries.at(-1)
  const savedError = lastEntry?.role === "system" ? lastEntry.text : undefined
  if (updating && sendTab)
    return {
      live: false,
      compacting: false,
      from: null,
      screen: null,
      thread: <Outbox model={model} taskId={task.id} tabId={sendTab} entries={entries} refresh={o.refresh} />,
      status: (
        <ChatRow as="output" lead="running" data-tp-part="bot-updating">
          <span className={s.CHAT_TOOL_TEXT_RUNNING}>{t("bots.updating")}</span>
        </ChatRow>
      ),
      onTool: false,
      tails: NO_TAILS,
    }
  const dead = tab?.engineAlive === false
  if (headless && engineTab) {
    return buildHeadlessResult({
      model,
      task,
      engineTab,
      headless,
      entries,
      details,
      compacting,
      status,
      running: open,
      savedError,
      refresh: o.refresh,
      tails: turn?.tails ?? NO_TAILS,
    })
  }
  const sentRows = sendTab && (
    <Outbox
      key="sent"
      model={model}
      taskId={task.id}
      tabId={sendTab}
      entries={entries}
      working={terminalBusy}
      dead={dead}
      refresh={o.refresh}
    />
  )
  const screenRows = tail && (
    <ScreenBlocks
      key="screen"
      blocks={tail.blocks}
      askedSaved={tail.askedSaved}
      details={details}
      menu={screen?.menu ?? null}
      working={screen?.working}
      running={open}
      steps={steps}
      words={words}
      skip={"\x1b"}
      onAnswer={(keys) =>
        // act-ok: 1 picked answer locks the question
        pressCard(keys).catch((e) => {
          if (!(e instanceof CardGone)) toast(requestErrorText(e), "error")
          throw e
        })
      }
    />
  )
  return {
    live,
    compacting: false,
    screen: tail ? screen : null,
    from: tail?.from ?? null,
    hidden,
    thread: (
      <>
        {screen?.error && !lastEntry?.interrupted && screen.error !== savedError && (
          <ChatRow as="output" lead="failed" className={s.CHAT_NOTE}>
            {screen.error}
          </ChatRow>
        )}
        {tail?.underSent ? [sentRows, screenRows] : [screenRows, sentRows]}
      </>
    ),
    status,
    onTool: runningLine !== undefined,
    tails: tail?.from == null ? (turn?.tails ?? NO_TAILS) : NO_TAILS,
  }
}
