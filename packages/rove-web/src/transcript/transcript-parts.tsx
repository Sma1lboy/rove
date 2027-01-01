import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { cn } from "@sma1lboy/rove-ui/cn.ts"
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from "react"
import type { TaskRow, TasksPayload } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { botById, chatsAsBot, isBot } from "../bots/bots.ts"
import { fileHome } from "../browser/file-home.ts"
import { t } from "../i18n/index.ts"
import { rowsAround } from "../lib/every-row.ts"
import type { AppModel } from "../model.ts"
import { ownFileBrief, roveApiBrief } from "../mods/rove-api-brief.ts"
import { useNarrow } from "../shell/layout.ts"
import { useSelector } from "../store.ts"
import { BOT_AVATAR_ROW, BOT_LINE, BOT_LINE_TEXT, BOT_MADE } from "../ui/chat/bot.ts"
import { ChatFoldRow, ChatRow, RowText, columns } from "../ui/chat/transcript-row.tsx"
import * as s from "../ui/chat/transcript.ts"
import { compactTokens } from "../usage/usage-data.ts"
import { renderLocalFile } from "./chat-images.tsx"
import { headlessLive, liveKey } from "./headless-live.ts"
import { inWords } from "./live/row-words.ts"
import { withoutName } from "./live/step-brief.ts"
import { ImagesContext, MarkdownView, MentionsContext } from "./markdown-view.tsx"
import { renderMention } from "./mentions.tsx"
import {
  InBotChat,
  InProject,
  TaskTitles,
  noticeStatus,
  noticeSummary,
  useNoticeLabel,
  useToolName,
} from "./notice-label.ts"
import { useEngineTab } from "./screen-chat.ts"
import { askLeft, askedAnswers } from "./tool-results.ts"
import { type Entry, type ToolLine, askedQuestions, isVerbatim, namesFile } from "./transcript-data.ts"

export interface TranscriptShow {
  readonly thinking?: boolean
  readonly output?: boolean
  readonly duration?: boolean
  readonly edits?: boolean
  readonly open?: boolean
}

const OUTPUT_LINES = 8
const PHONE_ROW_COLUMNS = 34
const EDIT_LINES = 14

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`
  if (ms < 10_000) {
    const seconds = Math.round(ms / 100) / 10
    if (seconds < 10) return `${seconds.toFixed(1)}s`
  }
  const total = Math.round(ms / 1000)
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  if (minutes < 60) return `${minutes}m ${String(total % 60).padStart(2, "0")}s`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`
}

export function runFor(ms: number): string {
  const secs = Math.max(1, Math.floor(ms / 1000))
  return secs < 60 ? `${secs}s` : duration(secs * 1000)
}

function editSides(input: unknown): { before: string; after: string } | null {
  if (!input || typeof input !== "object") return null
  const fields = Object.fromEntries(Object.entries(input).map(([key, value]) => [key.toLowerCase(), value]))
  const before = fields.old_string ?? fields.oldtext ?? fields.old_str ?? fields.old
  const after = fields.new_string ?? fields.newtext ?? fields.new_str ?? fields.new
  return typeof before === "string" && typeof after === "string" ? { before, after } : null
}

function EditBlock({ before, after }: { before: string; after: string }) {
  const lines = [
    ...before.split("\n").map((text) => ({ kind: "del" as const, text })),
    ...after.split("\n").map((text) => ({ kind: "add" as const, text })),
  ]
  const shown = lines.slice(0, EDIT_LINES)
  return (
    <pre className={s.CHAT_TOOL_FULL} data-tp-part="tool-edit">
      {shown.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one fixed text
        <span key={i} className={line.kind === "add" ? s.CHAT_EDIT_ADD : s.CHAT_EDIT_DEL} data-line={line.kind}>
          {line.kind === "add" ? "+ " : "- "}
          {line.text}
          {"\n"}
        </span>
      ))}
      {lines.length > shown.length && <span className="text-subtle">… +{lines.length - shown.length}</span>}
    </pre>
  )
}

interface MadeBots {
  readonly find: (bot: { name: string; id?: string }) => TaskRow | undefined
  readonly open: (taskId: string) => void
}
const Bots = createContext<MadeBots>({ find: () => undefined, open: () => {} })

export const LiveOutputKey = createContext<string | null>(null)

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span className={s.CHAT_ROW_WHEN} data-tp-part="tool-time">
      {runFor(now - since)}
    </span>
  )
}

export function taskMetaKey(rows: Pick<TasksPayload, "tasks" | "gates"> | null): string {
  if (!rows) return ""
  const tasks = rows.tasks
    .map(
      (r) =>
        `${r.id}:${r.label}:${r.workspace ?? ""}:${r.connector ?? ""}:${r.pr?.lifecycle ?? ""}:${r.pr?.number ?? ""}`,
    )
    .sort()
    .join("|")
  const gates = (rows.gates ?? []).map((g) => `${g.id}:${g.status}`).join("|")
  return `${tasks}#${gates}`
}

export function TaskTitlesFrom(props: { model: AppModel; taskId?: string; children: ReactNode }) {
  const { model, children, taskId } = props
  const tasksKey = useSelector(model.tasks, taskMetaKey)
  const farKey = useSelector(model.remote, (tasks) => taskMetaKey({ tasks, gates: [] }))
  const own = taskId ?? null
  const kept = useSelector(model.tasks, (all) => all?.archived?.some((row) => row.id === own) === true)
  const tab = useEngineTab(model, taskId ?? "")
  const outputKey = taskId && tab ? liveKey(taskId, tab) : null
  const rows = useMemo(() => (tasksKey === "" ? null : model.tasks.get()), [model, tasksKey])
  // biome-ignore lint/correctness/useExhaustiveDependencies: the keys say when the rows read from the model changed
  const every = useMemo(() => rows && { ...rows, tasks: rowsAround(model, own) }, [model, rows, own, farKey, kept])
  const bots = useMemo<MadeBots>(
    () => ({
      find: ({ name, id }) => {
        const tasks = rows?.tasks ?? []
        return (id ? botById(tasks, id) : undefined) ?? tasks.filter((task) => isBot(task) && task.label === name).pop()
      },
      open: (id) => model.select(id),
    }),
    [rows, model],
  )
  const mention = useCallback(
    (href: string) => renderMention(href, { rows: every, model, taskId }),
    [every, model, taskId],
  )
  const image = useCallback(
    (href: string, fallback: ReactNode) => renderLocalFile(href, { rows: every, model, taskId }, fallback),
    [every, model, taskId],
  )
  const titleOf = useCallback((id: string) => every?.tasks.find((row) => row.id === id)?.label, [every])
  const inProject = useCallback(
    (path: string) => (path.startsWith("/") ? fileHome(path, every?.tasks ?? [], own ?? undefined)?.rel : undefined),
    [every, own],
  )
  const inBotChat = chatsAsBot(every?.tasks.find((row) => row.id === own))
  return (
    <TaskTitles.Provider value={titleOf}>
      <InBotChat.Provider value={inBotChat}>
        <InProject.Provider value={inProject}>
          <Bots.Provider value={bots}>
            <MentionsContext.Provider value={mention}>
              <ImagesContext.Provider value={image}>
                <LiveOutputKey.Provider value={outputKey}>{children}</LiveOutputKey.Provider>
              </ImagesContext.Provider>
            </MentionsContext.Provider>
          </Bots.Provider>
        </InProject.Provider>
      </InBotChat.Provider>
    </TaskTitles.Provider>
  )
}

function MadeBot({ bot }: { bot: { name: string; id?: string } }) {
  const { find, open } = useContext(Bots)
  const task = find(bot)
  if (!task) return null
  return (
    <Button
      variant="row"
      className={cn(BOT_LINE, BOT_MADE, s.CHAT_ROW_STEP)}
      title={t("rove.botOpen", { name: task.label })}
      data-tp-part="made-bot"
      onClick={() => open(task.id)}
    >
      <BotAvatar task={task} className={BOT_AVATAR_ROW} />
      <span className={BOT_LINE_TEXT}>{task.label}</span>
    </Button>
  )
}

export function CompactionRow({ entry, flash, when }: { entry: Entry; flash: boolean; when: string }) {
  const before = entry.compaction?.tokensBefore
  return (
    <div className={s.chatCompactionClass({ flash })} data-index={entry.index} data-tp-part="compaction">
      <span className={s.CHAT_COMPACTION_TEXT}>
        {before === undefined
          ? t("transcript.compacted")
          : t("transcript.compactedFrom", { tokens: compactTokens(before) })}
      </span>
      {when && <span className={s.CHAT_COMPACTION_WHEN}>· {when}</span>}
    </div>
  )
}

export function NoticeRow({ entry, flash, when }: { entry: Entry; flash: boolean; when: string }) {
  const label = useNoticeLabel()
  const notice = entry.notice
  if (!notice) return null
  const kind = label(notice)
  return (
    <ChatFoldRow
      className={s.chatNoticeClass({ flash })}
      data-index={entry.index}
      data-tp-part="notice"
      data-status={notice.status}
      summary={
        <>
          <span className={s.CHAT_TOOL_NAME}>{kind}</span>
          {notice.status && <span className={s.chatNoticeStatus(notice.status)}>{noticeStatus(notice.status)}</span>}
          <span className={s.CHAT_TOOL_TEXT}>{noticeSummary(notice)}</span>
          {when && <span className={s.CHAT_ROW_WHEN}>{when}</span>}
        </>
      }
    >
      {notice.rove ? (
        <div className={s.CHAT_NOTICE_BODY}>
          <MarkdownView source={notice.details} />
        </div>
      ) : (
        <pre className={s.CHAT_TOOL_FULL}>{notice.details}</pre>
      )}
    </ChatFoldRow>
  )
}

type ToolRowProps = {
  tool: ToolLine
  failed: boolean
  stopped?: boolean
  declined?: boolean
  output?: string
  ran?: number
  began?: number
  running?: boolean
  plain?: boolean
  show: TranscriptShow
  className?: string
}

type SharedRunning = { toolId?: string; output?: string; ask?: { id: string } | null } | null

function LiveToolRow(props: ToolRowProps) {
  const key = useContext(LiveOutputKey)
  const shared = useSelector(headlessLive, (all) => (key ? (all[key] ?? null) : null))
  const card = shared?.ask?.question ? shared.ask.id : ""
  if (props.tool.callId && card.startsWith(`${props.tool.callId}:`)) return null
  return <ToolRowBody {...props} shared={shared} />
}

export function ToolRow(props: ToolRowProps) {
  return props.running ? <LiveToolRow {...props} /> : <ToolRowBody {...props} shared={null} />
}

function ToolRowBody(props: ToolRowProps & { shared: SharedRunning }) {
  const titleOf = useContext(TaskTitles)
  const inProject = useContext(InProject)
  const rove = roveApiBrief(props.tool.input, titleOf)
  const own = ownFileBrief(props.tool, props.running === true, props.failed)
  const broke = props.failed && !props.declined
  const stopped = broke && props.stopped === true
  const more = broke ? 1 : 0
  const asked = askedQuestions(props.tool.input)
  const picked = props.failed ? [] : askedAnswers(props.output)
  const left = askLeft(props.output)
  const question = asked.length > 0 && picked.length === 0
  const said = question && left?.kind === "said"
  const kept = [...(left?.picked.values() ?? [])]
  const sharedByRunningCalls = props.shared
  const waiting =
    props.running === true && (question || (!!props.tool.callId && sharedByRunningCalls?.ask?.id === props.tool.callId))
  const narrow = useNarrow()
  const unseen = !narrow && rove?.panel === true && /"shown":\s*0\b/.test(props.output ?? "")
  const note = question
    ? said
      ? kept.length > 0
        ? "transcript.saidRest"
        : "transcript.saidBelow"
      : waiting
        ? "transcript.awaitingAnswer"
        : left?.kind === "held"
          ? "transcript.heldQuestion"
          : left?.kind === "skipped"
            ? "transcript.skipped"
            : props.declined
              ? "transcript.noChoice"
              : props.failed || props.output
                ? null
                : "transcript.noAnswer"
    : unseen
      ? "transcript.panelUnseen"
      : props.declined
        ? left?.kind === "approvalHeld"
          ? "transcript.heldApproval"
          : "transcript.denied"
        : waiting
          ? "transcript.awaitingApproval"
          : null
  const answers = (given: readonly (string | undefined)[], blank: string) =>
    asked.map((text, i) => `${text}\n→ ${given[i] ?? blank}`).join("\n\n")
  const tool = rove
    ? {
        ...props.tool,
        name: "Rove",
        summary: rove.summary,
        full: props.failed ? (props.show.output || broke ? undefined : props.output?.trim() || undefined) : rove.full,
      }
    : own
      ? { ...props.tool, ...own }
      : picked.length > 0
        ? { ...props.tool, name: t("transcript.roveGate"), summary: picked.join(" · "), full: answers(picked, "") }
        : question
          ? {
              ...props.tool,
              name: t(kept.length > 0 ? "transcript.roveGate" : "transcript.question"),
              ...(waiting
                ? { summary: "" }
                : {
                    full: answers(
                      asked.map((text) => left?.picked.get(text)),
                      t(
                        said
                          ? "transcript.saidAnswer"
                          : broke
                            ? "transcript.askFailed"
                            : (note ?? "transcript.noChoice"),
                      ),
                    ),
                  }),
              ...(kept.length > 0 && { summary: kept.join(" · ") }),
            }
          : inWords(props.tool, titleOf, props.plain === true, inProject)
  const shownName = useToolName(tool.name)
  const asSaved = tool.summary === props.tool.summary
  const file = asSaved ? namesFile(tool.input) : "file" in tool && tool.file === true
  const verbatim = file || (asSaved && isVerbatim(tool.input))
  const cut = narrow && columns(tool.name + tool.summary) > PHONE_ROW_COLUMNS
  const full = tool.full ?? (cut ? tool.summary : undefined)
  const { show } = props
  const edit = show.edits ? editSides(tool.input) : null
  const liveId = sharedByRunningCalls?.toolId
  const inThisScript = typeof props.tool.input === "string" && liveId?.startsWith("exec-")
  const matched = !liveId || liveId === props.tool.callId || inThisScript
  const output = props.output ?? (props.running && matched ? sharedByRunningCalls?.output : "")
  const tail =
    !props.declined && picked.length === 0 && (show.output || props.running || (broke && !question)) && output
      ? output.trimEnd().split("\n")
      : null
  const line: ReactNode = (
    <>
      {shownName && (
        <span key="name" className={s.CHAT_TOOL_NAME} data-tp-part="tool-name">
          {shownName}
        </span>
      )}
      <RowText
        key="text"
        text={verbatim ? tool.summary : withoutName(tool.name, tool.summary)}
        file={file}
        className={props.running && !waiting ? s.CHAT_TOOL_TEXT_RUNNING : s.CHAT_TOOL_TEXT}
        data-tp-part="tool-arg"
      />
      {props.running && props.began && !waiting ? <Elapsed key="elapsed" since={props.began} /> : null}
      {show.duration && props.ran !== undefined && (
        <span key="ran" className={s.CHAT_ROW_WHEN} data-tp-part="tool-time">
          {duration(props.ran)}
        </span>
      )}
      {broke && (
        <span
          key="failed"
          className={stopped ? s.CHAT_TOOL_FAILED : s.CHAT_ROW_WHEN}
          data-tp-part={stopped ? undefined : "tool-missed"}
        >
          {t(question ? "transcript.askFailed" : stopped ? "transcript.failed" : "transcript.missed")}
        </span>
      )}
      {note && (
        <span key="declined" className={s.CHAT_ROW_WHEN} data-tp-part="tool-declined">
          {t(note)}
        </span>
      )}
    </>
  )
  const marks = {
    "data-tp-part": "tool",
    "data-tool": tool.name.toLowerCase(),
    "data-failed": stopped || undefined,
  }
  const spacing = cn(s.CHAT_ROW_STEP, props.className)
  const made = rove?.bot && !props.running && !props.failed ? <MadeBot bot={rove.bot} /> : null
  if (!full && !edit && !tail)
    return (
      <>
        <ChatRow
          lead={stopped ? "failed" : props.running && !waiting ? "running" : "ok"}
          className={spacing}
          {...marks}
        >
          {line}
        </ChatRow>
        {made}
      </>
    )
  return (
    <>
      <ChatFoldRow
        lead={props.running && !waiting ? "running" : "fold"}
        open={show.open && (edit !== null || tail !== null)}
        className={spacing}
        summary={line}
        summaryPart="tool-line"
        {...marks}
      >
        {full && (
          <pre className={s.CHAT_TOOL_FULL} data-tp-part="tool-full">
            {full}
          </pre>
        )}
        {edit && <EditBlock {...edit} />}
        {tail && (
          <pre className={s.CHAT_TOOL_FULL} data-tp-part="tool-output" data-failed={stopped || undefined}>
            {tail.length > OUTPUT_LINES + more && broke && `${tail[0]}\n`}
            {tail.length > OUTPUT_LINES + more && (
              <span className="text-subtle">
                … +{tail.length - OUTPUT_LINES - more}
                {"\n"}
              </span>
            )}
            {tail.slice(tail.length > OUTPUT_LINES + more ? -OUTPUT_LINES : 0).join("\n")}
            {props.running && "\n".repeat(Math.max(0, OUTPUT_LINES - tail.length))}
          </pre>
        )}
      </ChatFoldRow>
      {made}
    </>
  )
}

export function ToolsFold(props: {
  count: number
  earlier?: boolean
  bad?: boolean
  open?: boolean
  className?: string
  children: ReactNode
}) {
  return (
    <ChatFoldRow
      fit
      open={props.open}
      className={props.className}
      data-tp-part="tools-fold"
      summaryPart="tools-summary"
      summary={
        <>
          <span>{t(props.earlier ? "transcript.toolsEarlier" : "transcript.tools", { count: props.count })}</span>
          {props.bad && <span className={s.CHAT_TOOL_FAILED}>{t("transcript.toolsFailed", { count: 1 })}</span>}
        </>
      }
    >
      {props.children}
    </ChatFoldRow>
  )
}

export function Thinking({ text }: { text: string }) {
  const preview =
    text
      .split("\n")
      .find((line) => line.trim() !== "")
      ?.trim() ?? text
  return (
    <ChatFoldRow
      className={s.CHAT_ROW_STEP}
      data-tp-part="thinking"
      summaryTitle={text.slice(0, 600)}
      summary={
        <>
          <span className={s.CHAT_TOOL_NAME}>{t("transcript.thinking")}</span>
          <span className={s.CHAT_THINKING_PREVIEW}>{preview}</span>
        </>
      }
    >
      <p className={s.LIVE_THOUGHT}>{text}</p>
    </ChatFoldRow>
  )
}
