/**
 * The pieces of a Chat entry a theme package can ask the transcript to show: a call's output, how long it ran,
 * the two sides of an edit, and the engine's reasoning. Each carries a `data-tp-part` a package styles by.
 */

import type { ReactNode } from "react"
import { t } from "./i18n/index.ts"
import { markText } from "./markdown-view.tsx"
import type { ToolLine } from "./transcript-data.ts"
import * as s from "./ui/transcript.ts"

/** What the transcript draws beyond the Chat tab's own lines. All off there. */
export interface TranscriptShow {
  /** The engine's written reasoning, above the message it led to. */
  readonly thinking?: boolean
  /** The last lines of what a call returned, under its line. */
  readonly output?: boolean
  /** How long a call ran, at the end of its line. */
  readonly duration?: boolean
  /** The removed and added lines of a call that edits text. */
  readonly edits?: boolean
  /** Calls with something under them start open. */
  readonly open?: boolean
}

const OUTPUT_LINES = 8
const EDIT_LINES = 14

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`
  return `${Math.floor(ms / 60_000)}m ${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}s`
}

/** The two texts of an edit, whatever the engine calls them; null for a call that is not one. */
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

/** One tool call: its short line, opening to the whole argument and whatever `show` asks for. */
export function ToolRow(props: {
  tool: ToolLine
  failed: boolean
  needle: string
  output?: string
  /** How long it ran, in ms; absent until its result is in. */
  ran?: number
  show: TranscriptShow
}) {
  const { tool, show } = props
  const edit = show.edits ? editSides(tool.input) : null
  const tail = show.output && props.output ? props.output.trimEnd().split("\n") : null
  const line: ReactNode = (
    <>
      <span key="dot" className={s.toolDot(props.failed ? "failed" : "ok")} />
      <span key="name" className={s.CHAT_TOOL_NAME} data-tp-part="tool-name">
        {markText(tool.name, props.needle)}
      </span>
      <span key="text" className={s.CHAT_TOOL_TEXT} data-tp-part="tool-arg">
        {markText(tool.summary, props.needle)}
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

/** The reasoning that led to a message, as one quiet clamped paragraph. */
export function Thinking({ text }: { text: string }) {
  return (
    <p className={s.CHAT_THINKING} data-tp-part="thinking" title={text.slice(0, 600)}>
      {text}
    </p>
  )
}
