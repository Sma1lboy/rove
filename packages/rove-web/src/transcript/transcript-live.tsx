import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import type { ReactNode } from "react"
import { useEffect, useMemo } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { botTab, isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { ownFileBrief, roveApiBrief } from "../mods/rove-api-brief.ts"
import { useSelector, useStore } from "../store.ts"
import { streamKey } from "../terminal/term-contract.ts"
import { toast } from "../ui.ts"
import { ChatRow } from "../ui/chat/transcript-row.tsx"
import * as s from "../ui/chat/transcript.ts"
import { TypedMarkdown } from "./decode-text.tsx"
import { FailedTurn } from "./failed-turn.tsx"
import { doing, liveQuiet, unsettled, useHeadlessLive } from "./headless-live.ts"
import { Outbox } from "./outbox.tsx"
import { LiveStatus, ScreenBlocks } from "./screen-chat-view.tsx"
import { liveTail, noteDetails, screenIsLive, useEngineTab, useScreenChat } from "./screen-chat.ts"
import type { Entry, Transcript } from "./transcript-data.ts"
import { ToolRow, type TranscriptShow } from "./transcript-parts.tsx"

const NOTE_SHOW: TranscriptShow = { output: true, edits: true }
const NO_BLOCKS: readonly ScreenBlock[] = []

function buildNoteDetails(
  tail: ReturnType<typeof liveTail> | null,
  transcript: Transcript | null,
): Map<number, ReactNode> {
  const out = new Map<number, ReactNode>()
  if (!tail || !transcript) return out
  for (const [at, detail] of noteDetails(transcript.entries, transcript.thoughts, tail.blocks)) {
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
  doingNow: string
  onTool: boolean
  savedError: string | undefined
  refresh?: () => Promise<void>
}) {
  const { model, task, engineTab, headless, entries, details, compacting, doingNow, savedError } = o
  const toolId = headless.toolId
  const running =
    toolId && headless.tool && !entries.slice(-12).some((entry) => entry.tools.some((tool) => tool.callId === toolId))
      ? {
          callId: toolId,
          name: headless.tool.split(" ")[0] ?? "",
          summary: headless.tool.split(" ").slice(1).join(" "),
        }
      : null
  const settledText = unsettled(headless, entries)
  const liveText = liveQuiet(headless.text, headless.working) ? "" : headless.text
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
          idle={!headless.working && !compacting && !headless.ask}
          ask={headless.ask?.id}
        />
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
            output={headless.output}
            show={NOTE_SHOW}
          />
        )}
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
              title: headless.ask.title,
              tabs: headless.ask.steps?.map((step, i) => ({ ...step, keys: `step:${i}` })),
              body: headless.ask.body,
              options: headless.ask.options.map((option) => ({ ...option, keys: option.key })),
            }
          }
          skip={headless.ask?.options.some((option) => option.key === "deny") ? undefined : "deny"}
          onAnswer={(key) =>
            void model.client
              .request("live.control", { taskId: task.id, tabId: engineTab, op: "answer", id: headless.ask?.id, key })
              .catch((e) => toast(String(e), "error"))
          }
        />
      </>
    ),
    status: (headless.working || compacting) && !headless.ask && <LiveStatus text={doingNow} />,
    onTool: o.onTool,
  }
}

export function useLiveChat(o: {
  model: AppModel
  task: TaskRow
  active: boolean
  entries: readonly Entry[]
  transcript: Transcript | null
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
} {
  const { model, task, entries, transcript } = o
  const kind = task.rowStatus?.kind
  const shown = useEngineTab(model, task.id)
  const engineTab = o.tab ?? shown
  const headless = useHeadlessLive(model, task.id, engineTab, o.active)
  const screen = useScreenChat(
    model,
    task.id,
    engineTab,
    task.engine?.protocol,
    o.active && transcript !== null && !headless,
  )
  const live = screen ? screenIsLive(screen) : kind === "running" || kind === "needs-input"
  const tail = useMemo(
    () => (screen && live ? liveTail(entries, screen.blocks, task.engine?.protocol === "codex") : null),
    [screen, live, entries, task.engine?.protocol],
  )
  const details = useMemo(() => buildNoteDetails(tail, transcript), [tail, transcript])
  const last = entries
    .slice(-3)
    .flatMap((entry) => entry.tools)
    .at(-1)
  const open =
    last &&
    transcript &&
    !transcript.outputs.has(last.callId) &&
    !transcript.ended.has(last.callId) &&
    !transcript.failed.has(last.callId)
  const labelsKey = useSelector(model.tasks, (rows) =>
    open
      ? (rows?.tasks
          .map((row) => `${row.id}:${row.label}`)
          .sort()
          .join("|") ?? "")
      : "",
  )
  const brief = useMemo(
    () =>
      open && labelsKey !== undefined
        ? roveApiBrief(last.input, (id) => model.tasks.get()?.tasks.find((row) => row.id === id)?.label)
        : null,
    [open, last, model, labelsKey],
  )
  const own = open ? ownFileBrief(last, true) : null
  const compacting = headless?.compacting === true
  const step = compacting
    ? t("transcript.compacting")
    : open
      ? (brief?.summary ?? own?.summary ?? `${last.name} ${last.summary}`)
      : headless?.text
        ? t("bots.writing")
        : null
  const doingNow = compacting
    ? t("transcript.compacting")
    : (brief?.summary ?? own?.summary ?? (headless?.tool || t("bots.thinking")))
  const busy = (headless?.working === true || compacting) && !headless?.ask
  useEffect(() => {
    if (busy ? step === null : !(task.id in doing.get())) return
    const { [task.id]: _old, ...rest } = doing.get()
    doing.set(busy && step ? { ...rest, [task.id]: step } : rest)
  }, [busy, step, task.id])
  const lastEntry = entries.at(-1)
  const savedError = lastEntry?.role === "system" ? lastEntry.text : undefined
  const sendTab = engineTab ?? (isBot(task) ? botTab([]) : null)
  const dead = useStore(model.tabs)[task.id]?.find((row) => row.id === sendTab)?.engineAlive === false
  if (headless && engineTab) {
    return buildHeadlessResult({
      model,
      task,
      engineTab,
      headless,
      entries,
      details,
      compacting,
      doingNow,
      onTool: !compacting && !!(brief ?? own ?? headless.tool),
      savedError,
      refresh: o.refresh,
    })
  }
  return {
    live,
    compacting: false,
    screen: tail ? screen : null,
    from: tail?.from ?? null,
    thread: (
      <>
        {screen?.error && !lastEntry?.interrupted && screen.error !== savedError && (
          <ChatRow as="output" lead="failed" className={s.CHAT_NOTE}>
            {screen.error}
          </ChatRow>
        )}
        {sendTab && (
          <Outbox model={model} taskId={task.id} tabId={sendTab} entries={entries} dead={dead} refresh={o.refresh} />
        )}
        {tail && (
          <ScreenBlocks
            blocks={tail.blocks}
            details={details}
            menu={screen?.menu ?? null}
            skip={"\x1b"}
            onAnswer={(keys) =>
              engineTab &&
              void model.client
                .request("term.input", { stream: streamKey(task.id, engineTab), data: keys })
                .catch((e) => toast(String(e), "error"))
            }
          />
        )}
      </>
    ),
    status: screen && live && screen.working && <LiveStatus text={screen.status?.text ?? ""} />,
    onTool: false,
  }
}
