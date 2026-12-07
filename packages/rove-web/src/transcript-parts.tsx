import { type ReactNode, createContext, useContext } from "react"
import { t } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { ownFileBrief, roveApiBrief } from "./rove-api-brief.ts"
import { useStore } from "./store.ts"
import type { Entry, Notice, ToolLine } from "./transcript-data.ts"
import { Mark } from "./ui/glyph.tsx"
import * as s from "./ui/transcript.ts"

export interface TranscriptShow {
  readonly thinking?: boolean
  readonly output?: boolean
  readonly duration?: boolean
  readonly edits?: boolean
  readonly open?: boolean
}

const OUTPUT_LINES = 8
const EDIT_LINES = 14

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
  return `${Math.floor(ms / 60_000)}m ${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}s`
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

const TaskTitles = createContext<(taskId: string) => string | undefined>(() => undefined)

export function TaskTitlesFrom({ model, children }: { model: AppModel; children: ReactNode }) {
  const rows = useStore(model.tasks)
  return (
    <TaskTitles.Provider value={(id) => rows?.tasks.find((row) => row.id === id)?.label}>
      {children}
    </TaskTitles.Provider>
  )
}

export function useNoticeLabel(): (notice: Notice) => string {
  const titleOf = useContext(TaskTitles)
  return (notice) =>
    !notice.rove
      ? notice.kind
      : notice.rove === "peer"
        ? t("transcript.rovePeer", { who: (notice.from && titleOf(notice.from)) ?? t("transcript.roveSession") })
        : t(
            notice.rove === "report"
              ? "transcript.roveReport"
              : notice.rove === "worker"
                ? "transcript.roveWorker"
                : "transcript.roveGate",
          )
}

export function NoticeRow({ entry, flash, when }: { entry: Entry; flash: boolean; when: string }) {
  const label = useNoticeLabel()
  const notice = entry.notice
  if (!notice) return null
  const kind = label(notice)
  return (
    <details
      className={s.chatNoticeClass({ flash })}
      data-index={entry.index}
      data-tp-part="notice"
      data-status={notice.status}
    >
      <summary className={s.CHAT_FOLD_SUMMARY}>
        <Mark is="fold" className={s.CHAT_FOLD_CHEVRON} />
        <span className="flex-none">{kind}</span>
        {notice.status && <span className={s.chatNoticeStatus(notice.status)}>{notice.status}</span>}
        <span className={s.CHAT_TOOL_TEXT}>{notice.summary}</span>
        <span className="flex-none">{when}</span>
      </summary>
      <div className={s.CHAT_FOLD_BODY}>
        {notice.rove ? (
          <div className={s.CHAT_NOTICE_BODY}>
            <MarkdownView source={notice.details} />
          </div>
        ) : (
          <pre className={s.CHAT_TOOL_FULL}>{notice.details}</pre>
        )}
      </div>
    </details>
  )
}

export function ToolRow(props: {
  tool: ToolLine
  failed: boolean
  output?: string
  ran?: number
  running?: boolean
  show: TranscriptShow
}) {
  const titleOf = useContext(TaskTitles)
  const rove = props.failed ? null : roveApiBrief(props.tool.input, titleOf)
  const own = props.failed ? null : ownFileBrief(props.tool, props.running === true)
  const tool = rove
    ? { ...props.tool, name: "Rove", summary: rove.summary, full: rove.full }
    : own
      ? { ...props.tool, ...own }
      : props.tool
  const { show } = props
  const edit = show.edits ? editSides(tool.input) : null
  const tail = show.output && props.output ? props.output.trimEnd().split("\n") : null
  const line: ReactNode = (
    <>
      <span key="dot" className={s.toolDot(props.failed ? "failed" : props.running ? "running" : "ok")} />
      <span key="name" className={s.CHAT_TOOL_NAME} data-tp-part="tool-name">
        {tool.name}
      </span>
      <span key="text" className={props.running ? s.CHAT_TOOL_TEXT_RUNNING : s.CHAT_TOOL_TEXT} data-tp-part="tool-arg">
        {tool.summary}
      </span>
      {show.duration && props.ran !== undefined && (
        <span key="ran" className={s.CHAT_WHEN} data-tp-part="tool-time">
          {duration(props.ran)}
        </span>
      )}
      {props.failed && (
        <span key="failed" className={s.CHAT_TOOL_FAILED}>
          {t("transcript.failed")}
        </span>
      )}
    </>
  )
  const marks = {
    "data-tp-part": "tool",
    "data-tool": tool.name.toLowerCase(),
    "data-failed": props.failed || undefined,
  }
  if (!tool.full && !edit && !tail)
    return (
      <p className={s.CHAT_TOOL} title={`${tool.name} ${tool.summary}`} {...marks}>
        {line}
      </p>
    )
  return (
    <details className={s.CHAT_TOOL_FOLD} open={show.open && (edit !== null || tail !== null)} {...marks}>
      <summary
        className={s.CHAT_TOOL_OPEN}
        data-tp-part="tool-line"
        title={`${tool.name} ${tool.full ?? tool.summary}`.slice(0, 600)}
      >
        {line}
      </summary>
      {tool.full && (
        <pre className={s.CHAT_TOOL_FULL} data-tp-part="tool-full">
          {tool.full}
        </pre>
      )}
      {edit && <EditBlock {...edit} />}
      {tail && (
        <pre className={s.CHAT_TOOL_FULL} data-tp-part="tool-output" data-failed={props.failed || undefined}>
          {tail.length > OUTPUT_LINES && (
            <span className="text-subtle">
              … +{tail.length - OUTPUT_LINES}
              {"\n"}
            </span>
          )}
          {tail.slice(-OUTPUT_LINES).join("\n")}
        </pre>
      )}
    </details>
  )
}

export function Thinking({ text }: { text: string }) {
  return (
    <p className={s.CHAT_THINKING} data-tp-part="thinking" title={text.slice(0, 600)}>
      {text}
    </p>
  )
}
