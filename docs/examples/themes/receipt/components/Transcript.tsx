import React from "react"
import { clock, dropCd, editStats, took, toolName } from "./paper.tsx"

export interface Tool {
  readonly id: string
  readonly name: string
  readonly summary: string
  readonly failed: boolean
  readonly input?: unknown
  readonly output?: string
  readonly endedAt?: number
}
export interface Entry {
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  readonly at: number
  readonly text: string
  readonly tools: readonly Tool[]
  readonly thinking?: string
}

/** Inline `code` and **bold** in a message; the rest stays plain text. */
function inline(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one string
      <code key={i}>{part.slice(1, -1)}</code>
    ) : part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one string
      <strong key={i}>{inline(part.slice(2, -2))}</strong>
    ) : (
      part
    ),
  )
}

/** A printout box: ✓ / PASS lines inked green, ✗ / FAIL red. */
function Printout({ lines, failed }: { lines: readonly string[]; failed?: boolean }) {
  return (
    <div className={`rc-stream ${failed ? "is-failed" : ""}`}>
      {lines.map((l, j) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines of one block
        <div key={j}>
          {/^\s*(✓|✔|PASS|ok\b)/.test(l) ? (
            <span className="ok">{l}</span>
          ) : /^\s*(✗|✕|×|FAIL|error)/i.test(l) ? (
            <span className="no">{l}</span>
          ) : (
            l
          )}
        </div>
      ))}
    </div>
  )
}

const OUTPUT_LINES = 6

/** A shell call's result, its last lines: what the mockup prints under a running test. */
function ToolOutput({ tool }: { tool: Tool }) {
  if (!tool.output || !(tool.failed || /^(bash|shell|exec|local_shell|run)/i.test(toolName(tool.name)))) return null
  // Deep indentation is layout, not content: two spaces keep the shape without wrapping a narrow box.
  const all = tool.output
    .replace(/\s+$/, "")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => l.replace(/^\s{3,}/, "  "))
  if (all.length === 0) return null
  const lines = all.length > OUTPUT_LINES ? [`… +${all.length - OUTPUT_LINES}`, ...all.slice(-OUTPUT_LINES)] : all
  return <Printout lines={lines} failed={tool.failed} />
}

/** A message's text: prose as prose, fenced blocks as the printout box with ✓ / ✗ lines inked. */
function Message({ text }: { text: string }) {
  const parts = text.split(/```[^\n]*\n?/)
  return (
    <>
      {parts.map((part, i) => {
        const body = part.replace(/^\n+|\n+$/g, "")
        if (!body) return null
        // biome-ignore lint/suspicious/noArrayIndexKey: parts of one message
        if (i % 2 === 1) return <Printout key={i} lines={body.split("\n")} />
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one message
          <div className="rc-text" key={i}>
            {inline(body)}
          </div>
        )
      })}
    </>
  )
}

const DIFF_LINES = 8

/** An edit call as the mockup's diff card: removed lines, then added lines, capped. */
function DiffCard({ tool }: { tool: Tool }) {
  const stats = editStats(tool)
  const input = (tool.input ?? {}) as Record<string, unknown>
  const rem = typeof input.old_string === "string" ? input.old_string.split("\n") : []
  const add =
    typeof input.new_string === "string"
      ? input.new_string.split("\n")
      : typeof input.content === "string"
        ? input.content.split("\n")
        : []
  if (!stats || rem.length + add.length === 0) return null
  const shown = [...rem.map((s) => ["rem", `- ${s}`]), ...add.map((s) => ["add", `+ ${s}`])]
  return (
    <div className="rc-diff">
      <div className="rc-diff-h rc-tnum">
        <span>{tool.summary}</span>
        <span>
          <span className="add">+{stats.add}</span>
          <span className="rem">-{stats.rem}</span>
        </span>
      </div>
      {shown.slice(0, DIFF_LINES).map(([kind, line], i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines of one diff
        <pre key={i} className={`dl-${kind}`}>
          {line}
        </pre>
      ))}
      {shown.length > DIFF_LINES && <pre className="dl-ctx"> … {shown.length - DIFF_LINES}</pre>}
    </div>
  )
}

/** The conversation as the mockup's log: prompt slips, tool rows with path chips, diff cards, printouts. */
export function Transcript({
  entries,
  running,
  thinkingLabel,
}: { entries: readonly Entry[]; running: boolean; thinkingLabel: string }) {
  const lastTool = running ? entries.at(-1)?.tools.at(-1)?.id : undefined
  return (
    <>
      {entries.map((e) => {
        if (e.role === "user")
          return (
            <div className="rc-prompt" key={e.index}>
              <span className="sig">❯</span>
              <span className="txt">{e.text}</span>
            </div>
          )
        if (e.role === "system")
          return e.text ? (
            <div className="rc-sys" key={e.index}>
              {e.text}
            </div>
          ) : null
        return (
          <React.Fragment key={e.index}>
            {e.thinking && (
              <div className="rc-think">
                ▸ {thinkingLabel} · {e.thinking}
              </div>
            )}
            {e.text && <Message text={e.text} />}
            {e.tools.map((tool) => (
              <React.Fragment key={tool.id}>
                <div className="rc-tool rc-tnum">
                  <span className={`bullet ${tool.failed ? "err" : tool.id === lastTool ? "run" : ""}`} />
                  <span className="verb">{toolName(tool.name)}</span>
                  {tool.summary && <span className="arg">{dropCd(tool.summary)}</span>}
                  <span className="dur" title={clock(e.at)}>
                    {took({ at: e.at, endedAt: tool.endedAt }) ||
                      (tool.endedAt ? clock(e.at) : tool.id === lastTool ? "running…" : clock(e.at))}
                  </span>
                </div>
                {/edit|write|patch/i.test(toolName(tool.name)) && <DiffCard tool={tool} />}
                <ToolOutput tool={tool} />
              </React.Fragment>
            ))}
          </React.Fragment>
        )
      })}
    </>
  )
}
