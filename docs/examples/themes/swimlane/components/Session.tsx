import React, { type CSSProperties, type ReactNode, useState } from "react"
import { Dock } from "./Dock.tsx"
import { type Entry, Transcript } from "./Transcript.tsx"
import {
  Css,
  type Decision,
  type Session,
  type Words,
  centreView,
  engineGlyph,
  repoName,
  root,
  span,
  statusLook,
  tokens,
  useNow,
  useStore,
  words,
} from "./shared.tsx"

interface Open {
  readonly taskId: string
  readonly title: string
  readonly branch?: string
  readonly worktree?: string
  readonly repo?: string
  readonly engineId?: string
  readonly engineName?: string
  readonly engineFamily?: string
  readonly engineColor?: string
  readonly model?: string
  readonly statusKind: string
  readonly tabs: readonly { readonly id: string; readonly label: string; readonly active: boolean }[]
  readonly onSelectTab: (tabId: string) => void
  readonly narrow?: boolean
  readonly onSend?: (text: string) => void
  readonly transcript?: readonly Entry[]
  readonly sessions?: readonly Session[]
  readonly decisions?: readonly Decision[]
  readonly context?: { readonly used: number; readonly percent: number | null; readonly window: number | null } | null
}

interface Props {
  readonly data: Open
  readonly defaultNode?: ReactNode
  readonly mode?: string
  readonly locale?: string
}

const engStyle = (data: Open) => ({ "--sw-eng": data.engineColor ?? "var(--sw-claude)" }) as CSSProperties

function ViewSwitch({ w }: { w: Words }) {
  const view = useStore(centreView)
  return (
    <fieldset className="swl-seg2">
      <button type="button" aria-pressed={view === "terminal"} onClick={() => centreView.set("terminal")}>
        Terminal
      </button>
      <button type="button" aria-pressed={view === "cards"} onClick={() => centreView.set("cards")}>
        Cards
      </button>
    </fieldset>
  )
}

function Head({ data, w }: { data: Open; w: Words }) {
  const look = statusLook(data.statusKind, w)
  return (
    <div className="swl-thead">
      <div className="swl-teng">{engineGlyph(data)}</div>
      <div className="swl-ttl-wrap">
        <div className="swl-ttl">{data.title}</div>
        <div className="swl-tmeta">
          {data.repo && (
            <span className="swl-wt">
              {repoName(data.repo)}
              {data.worktree ? `/${data.worktree}` : ""}
            </span>
          )}
          {data.branch && <span className="swl-branch">{data.branch}</span>}
          {data.model && <span className="swl-model">{data.model}</span>}
        </div>
      </div>
      {data.tabs.length > 1 && (
        <div className="swl-tabs">
          {data.tabs.map((t) => (
            <button type="button" key={t.id} aria-pressed={t.active} onClick={() => data.onSelectTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      <ViewSwitch w={w} />
      <div className={`swl-aurora ${look.cls === "running" ? "" : look.cls}`} />
    </div>
  )
}

/** Engine glyph, title, workspace / branch chips, model, the session's tabs, and the Terminal | Cards switch. */
export function SessionHeader({ data, mode, locale }: Props) {
  // On a phone Rove's back bar already names the session; the switch moves into the body there.
  if (data.narrow) return null
  return (
    <div {...root(mode)} style={engStyle(data)}>
      <Css />
      <Head data={data} w={words(locale)} />
    </div>
  )
}

function Composer({ data, w }: { data: Open; w: Words }) {
  const [text, setText] = useState("")
  return (
    <form
      className="swl-composer"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        data.onSend?.(text.trim())
        setText("")
      }}
    >
      <span className="p">&gt;</span>
      <input value={text} placeholder={w.composer} onChange={(e) => setText(e.currentTarget.value)} />
      <button type="submit" className="swl-send">
        {w.send}
      </button>
    </form>
  )
}

/** The centre: the conversation as cards by default, Rove's terminal on the switch. */
export function SessionBody({ data, defaultNode, mode, locale }: Props) {
  const w = words(locale)
  const view = useStore(centreView)
  const entries = data.transcript ?? []
  const waiting = data.statusKind === "needs-input"
  const decision = data.decisions?.find((d) => d.sessionId === data.taskId)
  let ask = ""
  for (const e of entries) if (e.role === "assistant" && e.text.trim()) ask = e.text.trim()
  ask = ask.split("\n").filter(Boolean).pop() ?? ""
  return (
    <div className={`swl-centre ${data.narrow ? "swl-narrow" : ""}`} {...root(mode)} style={engStyle(data)}>
      <Css />
      {data.narrow && (
        <div className="swl-narrow-switch">
          <ViewSwitch w={w} />
        </div>
      )}
      {view === "terminal" ? (
        <div className="swl-term">{defaultNode}</div>
      ) : (
        <>
          <Transcript entries={entries} running={data.statusKind === "running"} w={w} />
          {(waiting || decision) && <Dock decision={decision} ask={ask} w={w} />}
          <Composer data={data} w={w} />
        </>
      )}
    </div>
  )
}

/** Engine and model, how long the session has run, its uncommitted lines, context, and the sessions that are moving. */
export function SessionFooter({ data, mode, locale }: Props) {
  const w = words(locale)
  const now = useNow(30_000)
  const sessions = data.sessions ?? []
  const me = sessions.find((s) => s.id === data.taskId)
  const crew = sessions
    .filter((s) => s.id === data.taskId || s.statusKind === "running" || s.statusKind === "needs-input")
    .slice(0, 9)
  const ctx = data.context
  const diff = me?.diffStats
  return (
    <div className="swl-tfoot" {...root(mode)} style={engStyle(data)}>
      <Css />
      <div className="swl-tfoot-top">
        <span className="eng">
          {engineGlyph(data)} {data.engineName ?? ""} {data.model ?? ""}
        </span>
        {me?.createdAt ? <span>◷ {span(now - me.createdAt)}</span> : null}
        {diff && (diff.added > 0 || diff.removed > 0) && (
          <span style={{ color: "var(--sw-success)" }}>
            +{diff.added} <span style={{ color: "var(--sw-error)" }}>−{diff.removed}</span>
          </span>
        )}
        {ctx && (
          <div className="swl-ctx">
            <span>ctx {tokens(ctx.used)}</span>
            {ctx.percent !== null && (
              <div className="bar">
                <i style={{ width: `${Math.min(100, ctx.percent)}%` }} />
              </div>
            )}
          </div>
        )}
      </div>
      {!data.narrow && crew.length > 0 && (
        <div className="swl-crew">
          {crew.map((s) => {
            const dot =
              s.statusKind === "needs-input"
                ? "var(--sw-wait)"
                : s.statusKind === "running"
                  ? "var(--sw-success)"
                  : (s.engineColor ?? "var(--sw-muted)")
            return (
              <button
                type="button"
                key={s.id}
                className="swl-crew-pill"
                aria-current={s.id === data.taskId}
                onClick={s.onSelect}
                title={s.title}
              >
                <span className="swl-dot" style={{ background: dot }} />
                <span>{s.worktree || s.title}</span>
                {s.since > 0 && <span style={{ color: "var(--sw-subtle)" }}>{span(now - s.since)}</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
