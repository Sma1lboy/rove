import type React from "react"
import { useLayoutEffect, useRef, useState } from "react"
import {
  type Commit,
  type Mode,
  type Pr,
  SIG_DOT,
  type Session,
  Style,
  type Words,
  glyph,
  lineCodes,
  pickStation,
  root,
  short,
  signal,
  took,
  toolName,
  useStation,
  words,
} from "./shared.tsx"

interface Tool {
  readonly id: string
  readonly name: string
  readonly summary: string
  readonly failed: boolean
  readonly output?: string
  readonly endedAt?: number
}
interface Entry {
  readonly index: number
  readonly role: "user" | "assistant" | "system"
  readonly at: number
  readonly text: string
  readonly tools: readonly Tool[]
  readonly thinking?: string
}
interface Props {
  readonly data: {
    readonly taskId: string
    readonly title: string
    readonly branch?: string
    readonly engineName?: string
    readonly engineColor?: string
    readonly engineFamily?: string
    readonly worktree?: string
    readonly model?: string
    readonly statusKind: string
    readonly narrow: boolean
    readonly onSend: (text: string) => void
    readonly sessions?: readonly Session[]
    readonly commits?: readonly Commit[]
    readonly transcript?: readonly Entry[]
    readonly decisions?: readonly Decision[]
  }
  readonly defaultNode: React.ReactNode
  readonly mode: Mode
  readonly locale: string
}

/** A question the session put to its owner; answering it hands the answer to the session's engine. */
interface Decision {
  readonly id: string
  readonly sessionId: string
  readonly question: string
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly recommended?: string
  readonly onAnswer: (answer: { option: string } | { text: string }) => void
}

// The cab's Terminal / Traces choice outlives a switch to another line.
let lastView: "log" | "term" = "log"
const SHOWN = 80

/** The driver's cab: line badge header, the stop strip of real commits, the conversation as a dispatch log, and "depart". */
export default function Cab({ data, defaultNode, mode, locale }: Props) {
  const t = words(locale)
  const [view, setView] = useState(lastView)
  const [draft, setDraft] = useState("")
  const log = useRef<HTMLDivElement | null>(null)
  const pinned = useRef(true)
  const me = data.sessions?.find((s) => s.id === data.taskId)
  const pr: Pr | undefined = me?.pr
  const code = lineCodes(data.sessions).get(data.taskId) ?? "·"
  const sig = signal(data.statusKind, pr)
  const eng = data.engineColor ?? "var(--sw-idle)"
  const commits = [...(data.commits ?? [])].reverse()
  const station = useStation(data.taskId)
  const now = station ?? (commits.length ? commits.length - 1 : null)
  const entries = (data.transcript ?? []).slice(-SHOWN)
  const live = sig === "run"

  useLayoutEffect(() => {
    const el = log.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  })

  const pick = (v: "log" | "term") => {
    lastView = v
    setView(v)
  }
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    data.onSend(text)
    setDraft("")
  }
  const held = data.decisions?.find((decision) => decision.sessionId === data.taskId)
  const lastAssistant = entries.findLastIndex((e) => e.role === "assistant" && e.text.trim())

  return (
    <div
      {...root(mode, `sw-cab ${data.narrow ? "narrow" : ""}`)}
      style={{ "--eng": eng, contain: "inline-size", overflow: "hidden", minWidth: 0 } as React.CSSProperties}
    >
      <Style />
      <div className="sw-cabhead">
        <span className={`sw-bullet ${sig}`}>{code}</span>
        <div className="sw-cabmeta">
          <div className="sw-cabrow">
            <span className="sw-cabtitle" title={data.title}>
              {data.title}
            </span>
            <span className={`sw-pill ${sig}`}>
              {SIG_DOT[sig]} {t.status[sig]}
            </span>
          </div>
          <div className="sw-cabsub">
            {short(me?.baseRef)} ➔ {data.branch || me?.repo || "—"}
            {data.worktree ? ` · wt:${data.worktree}` : ""}
            {(data.model || data.engineName) && (
              <>
                {" · "}
                <span style={{ color: eng }}>{glyph(data.engineFamily)}</span> {data.model || data.engineName}
              </>
            )}
          </div>
        </div>
        <div className="sw-seg" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === "term"}
            className={view === "term" ? "on" : ""}
            onClick={() => pick("term")}
          >
            Terminal
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "log"}
            className={view === "log" ? "on" : ""}
            onClick={() => pick("log")}
          >
            Traces
          </button>
        </div>
      </div>

      <div className="sw-lcd">
        <span className="sw-lcd-dir" style={{ background: eng }}>
          {t.lcdDir(code)}
        </span>
        <div className="sw-stops">
          {commits.length === 0 && !pr && <span>{t.lcdNone}</span>}
          {commits.map((c, i) => (
            <span key={c.sha} style={{ display: "contents" }}>
              {i > 0 && <span className="sw-arrow">▸</span>}
              <button
                type="button"
                className={`sw-stop ${now === i ? "now" : ""}`}
                title={c.at ? `${c.subject} · ${new Date(c.at).toLocaleString()}` : c.subject}
                onClick={() => pickStation(data.taskId, i)}
              >
                {code}-{String(i + 1).padStart(2, "0")} {c.sha.slice(0, 7)}
              </button>
            </span>
          ))}
          {pr && (
            <>
              {commits.length > 0 && <span className="sw-arrow">▸</span>}
              <button
                type="button"
                className={`sw-stop ${station === "pr" ? "now" : ""}`}
                style={{ color: "var(--sw-merged)" }}
                onClick={() => pickStation(data.taskId, "pr")}
              >
                ◎ #{pr.number}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="sw-termwrap">
        {view === "term" ? (
          <div className="sw-term">{defaultNode}</div>
        ) : (
          <div
            className="sw-log"
            ref={log}
            onScroll={(e) => {
              const el = e.currentTarget
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
            }}
          >
            {entries.length === 0 && <div className="sw-empty">{t.emptyLog}</div>}
            {entries.map((e, i) => (
              <LogEntry
                key={e.index}
                t={t}
                entry={e}
                live={live && i === entries.length - 1}
                tone={i === lastAssistant ? (sig === "wait" ? "wait" : sig === "err" ? "err" : null) : null}
              />
            ))}
            {live && (
              <div className="sw-streaming">
                <span style={{ color: eng }}>{glyph(data.engineFamily)}</span> {t.streaming} ·{" "}
                <b style={{ color: eng }}>{code}</b>
                <span className="sw-cursor" />
              </div>
            )}
          </div>
        )}
      </div>

      {held && (
        <div className="sw-held" role="alert">
          <span className="sw-held-tag">◐ {t.held}</span>
          <span className="sw-held-q">{held.question}</span>
          <span className="sw-held-opts">
            {held.options.map((option) => (
              <button
                type="button"
                key={option.key}
                className={`sw-btn ${option.key === held.recommended ? "on" : ""}`}
                title={option.detail}
                onClick={() => held.onAnswer({ option: option.key })}
              >
                {option.label}
              </button>
            ))}
          </span>
        </div>
      )}
      <div className={`sw-aurora ${live ? "on" : ""}`} />
      <form className="sw-composer" onSubmit={send}>
        <span className="sw-glyph">❯</span>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={data.narrow ? t.placeholderShort : t.placeholder}
          aria-label={t.placeholder}
        />
        <button type="submit">{t.depart}</button>
      </form>
    </div>
  )
}

function LogEntry({ t, entry, live, tone }: { t: Words; entry: Entry; live: boolean; tone: "wait" | "err" | null }) {
  const text = entry.text.trim()
  const thought = entry.thinking?.trim().replace(/\s+/g, " ")
  return (
    <>
      {thought && (
        <div className="sw-sys" title={entry.thinking}>
          ▸ {t.thought} · {thought}
        </div>
      )}
      {entry.role === "user" && text && (
        <div className="sw-prompt">
          <span>&gt;</span>
          {text}
        </div>
      )}
      {entry.role === "system" && text && <div className="sw-sys">▸ {text}</div>}
      {entry.role === "assistant" &&
        text &&
        (tone === "wait" ? (
          <div className="sw-waitbox">◐ {text}</div>
        ) : tone === "err" ? (
          <div className="sw-alert">⚠ {text}</div>
        ) : (
          <div className="sw-text">{text}</div>
        ))}
      {entry.tools.map((tool) => {
        const out = tool.output?.trim()
        const n = out ? out.split("\n").length : 0
        const dim = [n ? t.nLines(n) : "", took(entry.at, tool.endedAt)].filter(Boolean).join(" · ")
        return (
          <div className="sw-tool" key={tool.id}>
            <i className={tool.failed ? "err" : tool.endedAt === undefined && live ? "live" : ""} />
            <span className="sw-verb">{toolName(tool.name)}</span>
            {tool.summary && (
              <span className="sw-arg" title={tool.summary}>
                {tool.summary}
              </span>
            )}
            {dim && (
              <span className="sw-dim" title={out?.slice(0, 600)}>
                {dim}
              </span>
            )}
          </div>
        )
      })}
    </>
  )
}
