import React, { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import Decisions, { type Decision } from "./Decisions.tsx"
import { Css, hm, useView, verb, words } from "./shared.tsx"

interface Tool {
  readonly id: string
  readonly name: string
  readonly summary: string
  readonly failed: boolean
  readonly input?: unknown
  readonly output?: string
  readonly endedAt?: number
}
interface Entry {
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  readonly at: number
  readonly text: string
  readonly thinking?: string
  readonly tools: readonly Tool[]
}
interface Props {
  readonly locale?: string
  readonly defaultNode: ReactNode
  readonly data: {
    readonly taskId: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly narrow: boolean
    readonly onSend: (text: string) => void
    readonly transcript?: readonly Entry[]
    readonly decisions?: readonly Decision[]
  }
}

/** A call's length as the mockup would print it: 820ms, 14.2s, 3m. */
const dur = (ms: number): string =>
  ms < 1000
    ? `${Math.max(0, Math.round(ms))}ms`
    : ms < 60000
      ? `${(ms / 1000).toFixed(1)}s`
      : `${Math.round(ms / 60000)}m`

const PAGE = 40
const CLAMP = 1400

/** Inline `code` as underlined mono, **strong** as weight; everything else plain type. */
function prose(text: string): ReactNode[] {
  const t = text.length > CLAMP ? `${text.slice(0, CLAMP)}…` : text
  return t.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string, in order.
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string, in order.
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <b key={i}>{part.slice(2, -2)}</b>
    return part
  })
}

/** What an edit changed, from the engine's own input: removed lines, then added ones, a few of each. */
function diffOf(input: unknown): { k: "a" | "r" | "c"; t: string }[] | null {
  if (!input || typeof input !== "object") return null
  const o = input as Record<string, unknown>
  const lines = (s: unknown) => (typeof s === "string" ? s.split("\n").filter((l) => l.trim() !== "") : [])
  if (typeof o.old_string === "string" && typeof o.new_string === "string") {
    const rem = lines(o.old_string)
    const add = lines(o.new_string)
    return [
      ...rem.slice(0, 4).map((t) => ({ k: "r" as const, t: `- ${t}` })),
      ...(rem.length > 4 ? [{ k: "c" as const, t: `  … ${rem.length - 4}` }] : []),
      ...add.slice(0, 5).map((t) => ({ k: "a" as const, t: `+ ${t}` })),
      ...(add.length > 5 ? [{ k: "c" as const, t: `  … ${add.length - 5}` }] : []),
    ]
  }
  if (typeof o.content === "string" && typeof o.file_path === "string") {
    const add = lines(o.content)
    return [
      ...add.slice(0, 4).map((t) => ({ k: "a" as const, t: `+ ${t}` })),
      ...(add.length > 4 ? [{ k: "c" as const, t: `  … ${add.length - 4}` }] : []),
    ]
  }
  return null
}

/** The first few non-empty lines of a tool's result, as the mockup prints them under the call. */
function outLines(out: string): string {
  const lines = out.split("\n").filter((l) => l.trim() !== "")
  const head = lines.slice(0, 3).map((l) => (l.length > 160 ? `${l.slice(0, 160)}…` : l))
  return lines.length > 3 ? `${head.join("\n")}\n… ${lines.length - 3}` : head.join("\n")
}

function Manuscript({ data, locale }: Omit<Props, "defaultNode">) {
  const w = words(locale)
  const all = data.transcript
  const [shown, setShown] = useState(PAGE)
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const entries = all ? all.slice(Math.max(0, all.length - shown)) : []
  const last = all?.[all.length - 1]
  const mine = (data.decisions ?? []).filter((d) => d.sessionId === data.taskId)
  // biome-ignore lint/correctness/useExhaustiveDependencies: new or growing messages and a new session are the triggers for keeping the view pinned to the bottom.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [all?.length, last?.text, last?.tools.length, data.taskId, mine.length])

  const color = data.engineColor ?? "var(--z-ink2)"
  const ticks: boolean[] = []
  const out: ReactNode[] = []
  for (const e of entries) {
    const time = hm(e.at)
    if (e.role === "user") {
      ticks.push(true)
      if (e.text.trim())
        out.push(
          <div key={`${e.index}u`} className="zen-entry zen-prompt">
            <span className="zen-prompt-mark" style={{ color }}>
              ›
            </span>
            <span>{prose(e.text)}</span>
          </div>,
        )
    } else if (e.role === "system") {
      ticks.push(false)
      if (e.text.trim())
        out.push(
          <div key={`${e.index}s`} className="zen-entry zen-system">
            {prose(e.text)}
          </div>,
        )
    } else {
      if (e.thinking?.trim()) {
        ticks.push(false)
        out.push(
          <div key={`${e.index}k`} className="zen-entry zen-thought">
            ▸ {w.thought} · {e.thinking.replace(/\s+/g, " ").trim()}
          </div>,
        )
      }
      if (e.text.trim()) {
        ticks.push(true)
        out.push(
          <div key={`${e.index}t`} className="zen-entry zen-say">
            {prose(e.text)}
            {e === last && data.statusKind === "running" && e.tools.length === 0 && <span className="zen-cursor" />}
          </div>,
        )
      }
      for (const tool of e.tools) {
        ticks.push(false)
        const diff = diffOf(tool.input)
        out.push(
          <div key={`${e.index}${tool.id}`} className="zen-entry zen-tool" data-failed={tool.failed}>
            <div className="zen-tool-head">
              <span className="zen-tool-dot" style={{ background: tool.failed ? "var(--z-err)" : color }} />
              <span className="zen-tool-verb" title={tool.name}>
                {verb(tool.name)}
              </span>
              <span className="zen-tool-arg" title={tool.summary}>
                {tool.summary}
              </span>
              <span className="zen-tool-time">
                {/* Measured from the message that made the call: the call itself has no start time. */}
                {tool.endedAt && e.at && tool.endedAt >= e.at ? `${dur(tool.endedAt - e.at)} · ` : ""}
                {time}
              </span>
            </div>
            {!diff && tool.output?.trim() && <div className="zen-tool-out">{outLines(tool.output)}</div>}
            {diff && diff.length > 0 && (
              <div className="zen-tdiff">
                {diff.map((d, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: diff lines are positional and never reorder.
                  <div key={i} className={`zen-dl zen-${d.k}`}>
                    {d.t}
                  </div>
                ))}
              </div>
            )}
          </div>,
        )
      }
    }
  }
  return (
    <div className="zen-stage">
      <div
        className="zen-scroll"
        ref={scroller}
        onScroll={(ev) => {
          const el = ev.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {all && all.length > shown && (
          <button type="button" className="zen-more" onClick={() => setShown((n) => n + PAGE)}>
            ↑ {w.earlier} {Math.min(PAGE, all.length - shown)}
          </button>
        )}
        {!all && <div className="zen-quiet">{w.loading}</div>}
        {all && out.length === 0 && <div className="zen-quiet">{w.empty}</div>}
        {out}
        <Decisions decisions={mine} w={w} />
      </div>
      <div className="zen-ruler" aria-hidden="true">
        {ticks.slice(-48).map((major, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: ruler ticks are positional.
          <span key={i} className={major ? "zen-tick zen-major" : "zen-tick"} />
        ))}
      </div>
    </div>
  )
}

/** The centre: the conversation as a manuscript with a bare input line, or Rove's terminal, by the header's switch. */
export default function SessionBody({ data, defaultNode, locale }: Props) {
  const w = words(locale)
  const view = useView()
  const [text, setText] = useState("")
  const narrow = data.narrow ? " zen-narrow" : ""
  if (view === "terminal")
    return (
      <div className="zen-root zen-term">
        <Css />
        {defaultNode}
      </div>
    )
  return (
    <div className={`zen-root zen-body${narrow}`}>
      <Css />
      <Manuscript key={data.taskId} data={data} locale={locale} />
      <form
        className="zen-composer"
        onSubmit={(e) => {
          e.preventDefault()
          const t = text.trim()
          if (!t) return
          data.onSend(t)
          setText("")
        }}
      >
        <span className="zen-sigil" style={{ color: data.engineColor ?? "var(--z-ink2)" }}>
          ›
        </span>
        <input
          type="text"
          value={text}
          placeholder={w.compose}
          aria-label={w.compose}
          onChange={(e) => setText(e.target.value)}
        />
        <span className="zen-hint">{w.send}</span>
      </form>
    </div>
  )
}
