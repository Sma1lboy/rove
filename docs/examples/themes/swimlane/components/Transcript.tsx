import React, { type CSSProperties, useEffect, useRef } from "react"
import { KIND_GLYPH, type Words, clock, took, toolKind, toolName } from "./shared.tsx"

export interface ToolCall {
  readonly id: string
  readonly name: string
  readonly summary: string
  readonly failed: boolean
  readonly input?: unknown
  readonly output?: string
  /** When its result came in (ms). */
  readonly endedAt?: number
}

export interface Entry {
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  readonly at: number
  readonly text: string
  readonly thinking?: string
  readonly tools: readonly ToolCall[]
}

interface Diff {
  readonly file: string
  readonly lines: readonly { readonly t: "add" | "rem"; readonly s: string }[]
}

const MAX_LINES = 8

/** The lines an edit call changed, read from the engine's own input; null when it is not an edit. */
function diffOf(tool: ToolCall): Diff | null {
  const input = tool.input
  if (!input || typeof input !== "object") return null
  const o = input as Record<string, unknown>
  const file = String(o.file_path ?? o.path ?? tool.summary ?? "")
  const lines: { t: "add" | "rem"; s: string }[] = []
  const push = (t: "add" | "rem", text: unknown) => {
    if (typeof text !== "string") return
    for (const line of text.split("\n")) lines.push({ t, s: `${t === "add" ? "+" : "-"} ${line}` })
  }
  const edits = Array.isArray(o.edits) ? (o.edits as Record<string, unknown>[]) : [o]
  for (const e of edits) {
    push("rem", e.old_string)
    push("add", e.new_string)
  }
  if (!lines.length && typeof o.content === "string") push("add", o.content)
  const patch = typeof o.patch === "string" ? o.patch : typeof o.input === "string" ? o.input : null
  if (!lines.length && patch) {
    for (const line of patch.split("\n")) {
      if (line.startsWith("+") && !line.startsWith("+++")) lines.push({ t: "add", s: line })
      else if (line.startsWith("-") && !line.startsWith("---")) lines.push({ t: "rem", s: line })
    }
  }
  return lines.length ? { file, lines } : null
}

/** Prose with its `code`, **bold** and # headings drawn; the rest as text. */
function Prose({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, n) => {
        const head = /^#{1,6}\s+/.test(line)
        const parts = line.replace(/^#{1,6}\s+/, "").split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed text, redrawn whole
          <React.Fragment key={n}>
            {n > 0 && "\n"}
            {parts.map((p, i) =>
              p.length > 2 && p.startsWith("`") && p.endsWith("`") ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed line
                <code key={i}>{p.slice(1, -1)}</code>
              ) : p.length > 4 && p.startsWith("**") && p.endsWith("**") ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed line
                <b key={i}>{p.slice(2, -2)}</b>
              ) : head ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed line
                <b key={i}>{p}</b>
              ) : (
                p
              ),
            )}
          </React.Fragment>
        )
      })}
    </>
  )
}

function Tool({ tool, at, w }: { tool: ToolCall; at: number; w: Words }) {
  const kind = toolKind(tool.name)
  const diff = diffOf(tool)
  const added = diff?.lines.filter((l) => l.t === "add").length ?? 0
  const removed = diff ? diff.lines.length - added : 0
  return (
    <div className="swl-entry" style={{ "--k": `var(--sw-${tool.failed ? "error" : kind})` } as CSSProperties}>
      <div className={`swl-tool ${tool.failed ? "failed" : ""}`}>
        <span className="tdot" />
        <span className="tverb">{toolName(tool.name)}</span>
        {tool.summary && <span className="targ">{tool.summary}</span>}
        <span className="tdur">
          {tool.failed
            ? `${KIND_GLYPH.failed} ${w.failed}`
            : tool.endedAt && at
              ? took(tool.endedAt - at)
              : at
                ? clock(at)
                : ""}
        </span>
      </div>
      {diff && (
        <div className="swl-diff">
          <div className="swl-diff-head">
            <span>{diff.file}</span>
            <span>
              <b style={{ color: "var(--sw-success)" }}>+{added}</b>{" "}
              <b style={{ color: "var(--sw-error)" }}>−{removed}</b>
            </span>
          </div>
          {diff.lines.slice(0, MAX_LINES).map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines of one fixed diff
            <div key={i} className={`swl-dl ${l.t}`}>
              {l.s}
            </div>
          ))}
          {diff.lines.length > MAX_LINES && <div className="swl-dl more">… {diff.lines.length - MAX_LINES}</div>}
        </div>
      )}
      {tool.failed && tool.output?.trim() && (
        <div className="swl-err">{tool.output.trim().split("\n").slice(0, 6).join("\n")}</div>
      )}
    </div>
  )
}

const KEEP = 60

/** A message the harness wrote in the user's turn (`<task-notification>…`): its summary, or its tag. */
function injected(text: string): string {
  const tag = /^\s*<([a-z][\w-]*)>/.exec(text)
  if (!tag) return ""
  return /<summary>([\s\S]*?)<\/summary>/.exec(text)?.[1]?.trim() || tag[1]
}

/** The conversation as the mockup's cards: prompt cards, tool rows with argument chips, diff cards, prose. */
export function Transcript({
  entries,
  running,
  w,
}: {
  entries: readonly Entry[]
  running: boolean
  w: Words
}) {
  const body = useRef<HTMLDivElement>(null)
  const last = entries[entries.length - 1]
  const lastKey = last ? `${last.index}:${last.tools.length}:${last.text.length}` : ""
  // Follow the newest entry, like a terminal does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lastKey is the trigger, a new entry or call
  useEffect(() => {
    const el = body.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lastKey])
  const shown = entries.slice(-KEEP)
  let lastTool: ToolCall | undefined
  for (const e of shown) for (const t of e.tools) lastTool = t
  return (
    <div className="swl-tbody" ref={body}>
      {shown.length === 0 && <div className="swl-empty">{w.emptyTranscript}</div>}
      {shown.map((e) => (
        <React.Fragment key={e.index}>
          {e.role === "user" && injected(e.text) && (
            <div className="swl-entry">
              <div className="swl-note">⏵ {injected(e.text)}</div>
            </div>
          )}
          {e.role === "user" && e.text.trim() && !injected(e.text) && (
            <div className="swl-entry">
              <div className="swl-prompt">
                <span className="caret">&gt;</span>
                {e.text.trim()}
              </div>
            </div>
          )}
          {e.thinking?.trim() && (
            <div className="swl-entry">
              <div className="swl-think">
                <span className="spark">✦</span>
                <span>
                  {w.thought} · {e.thinking.trim()}
                </span>
              </div>
            </div>
          )}
          {e.role !== "user" && e.text.trim() && (
            <div className="swl-entry">
              <div className="swl-msg">
                <Prose text={e.text.trim()} />
              </div>
            </div>
          )}
          {e.tools.map((t) => (
            <Tool key={t.id} tool={t} at={e.at} w={w} />
          ))}
        </React.Fragment>
      ))}
      {running && (
        <div className="swl-entry swl-live-line">
          <span className="swl-eq">
            <i />
            <i />
            <i />
          </span>
          <span>{lastTool ? `${toolName(lastTool.name)} ${lastTool.summary}` : w.working2}</span>
        </div>
      )}
    </div>
  )
}
