import { ui } from "@rove/theme"
import React, { type CSSProperties } from "react"
import {
  type Activity,
  Css,
  type Session,
  basename,
  engineGlyph,
  repoName,
  root,
  statusLook,
  tokens,
  toolName,
  words,
} from "./shared.tsx"

interface Common {
  readonly mode?: string
  readonly locale?: string
}

interface HeaderProps extends Common {
  readonly data: {
    readonly counts: Readonly<Record<string, number>>
    readonly filter: string | null
    readonly onFilter: (group: string | null) => void
    readonly taskCount: number
    readonly unreadCount: number
    readonly query: string
    readonly onSearch: (query: string) => void
    readonly onNewSession: () => void
    readonly onOpenInbox: () => void
    readonly pages: readonly {
      readonly id: string
      readonly label: string
      readonly active: boolean
      readonly onOpen: () => void
    }[]
  }
}

/** Page links, search with New, and the status filter as a sliding segmented bar. */
export function RailHeader({ data, mode, locale }: HeaderProps) {
  const w = words(locale)
  const segs = [
    { group: null, label: w.all, n: data.taskCount },
    { group: "working", label: w.working, n: data.counts.working ?? 0 },
    { group: "waiting-on-you", label: w.waiting, n: data.counts["waiting-on-you"] ?? 0 },
    { group: "attention", label: w.trouble, n: data.counts.attention ?? 0 },
  ]
  const at = Math.max(
    0,
    segs.findIndex((s) => s.group === data.filter),
  )
  return (
    <div className="swl-rhead" {...root(mode)} style={{ "--sw-eng": "var(--sw-claude)" } as CSSProperties}>
      <Css />
      <div className="swl-search-row">
        <div className="swl-search">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10.8 10.8L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <ui.SearchField value={data.query} onChange={data.onSearch} placeholder={w.search} />
        </div>
        <button type="button" className="swl-new" onClick={data.onNewSession}>
          {w.newSession}
        </button>
      </div>
      <fieldset className="swl-segbar">
        <div className="swl-seg-thumb" style={{ transform: `translateX(${at * 100}%)` }} />
        {segs.map((s) => (
          <button
            type="button"
            key={s.label}
            className="swl-seg-btn"
            aria-pressed={data.filter === s.group}
            onClick={() => data.onFilter(s.group)}
          >
            {s.label} {s.n}
          </button>
        ))}
      </fieldset>
    </div>
  )
}

interface GroupProps extends Common {
  readonly data: {
    readonly kind: "project" | "state"
    readonly label: string
    readonly repo?: string
    readonly count: number
    readonly collapsed: boolean
    readonly onToggle: () => void
    readonly onNewTask?: () => void
    readonly sessions?: readonly Session[]
  }
}

/** `ROVE ····· 3 active · 7`: the workspace name, how many of its sessions run, how many it has. */
export function RailGroup({ data, mode, locale }: GroupProps) {
  const w = words(locale)
  const name = repoName(data.repo) || data.label
  const active =
    data.kind === "project"
      ? (data.sessions ?? []).filter(
          (s) => repoName(s.repo) === name && (s.statusKind === "running" || s.statusKind === "busy"),
        ).length
      : 0
  return (
    <div
      className="swl-ws"
      // biome-ignore lint/a11y/useSemanticElements: it holds the "+" button, and a button cannot contain one
      role="button"
      tabIndex={0}
      aria-expanded={!data.collapsed}
      onClick={data.onToggle}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return
        e.preventDefault()
        data.onToggle()
      }}
      {...root(mode)}
    >
      <Css />
      <span className="swl-ws-dot" style={data.collapsed ? { opacity: 0.4 } : undefined} />
      <span className="swl-ws-name">{data.label}</span>
      <span className="swl-ws-count">
        {active > 0 ? `${active} ${w.active} · ` : ""}
        {data.count}
      </span>
      {data.onNewTask && (
        <button
          type="button"
          className="swl-ws-add"
          aria-label={w.newSession}
          onClick={(e) => {
            e.stopPropagation()
            data.onNewTask?.()
          }}
        >
          +
        </button>
      )}
    </div>
  )
}

interface RowProps extends Common {
  readonly data: {
    readonly id: string
    readonly title: string
    readonly branch?: string
    readonly worktree?: string
    readonly repo?: string
    readonly engineId?: string
    readonly engineName?: string
    readonly engineFamily?: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly selected: boolean
    readonly stale: boolean
    readonly depth: number
    readonly pr?: { readonly number: number; readonly state: string }
    readonly age?: string
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly onSelect: () => void
    readonly onMenu?: (event: unknown) => void
    readonly sessions?: readonly Session[]
    readonly activity?: readonly Activity[]
    readonly context?: { readonly used: number; readonly percent: number | null } | null
  }
}

function StatusPill({ data, w }: { data: RowProps["data"]; w: ReturnType<typeof words> }) {
  const look = statusLook(data.statusKind, w)
  if (look.cls === "running")
    return (
      <span className="swl-st running">
        <span className="swl-eq">
          <i />
          <i />
          <i />
        </span>
        {look.label}
      </span>
    )
  if (look.cls === "waiting") return <span className="swl-st waiting">⚡ {look.label}</span>
  if (look.cls === "error") return <span className="swl-st error">✕ {look.label}</span>
  if (data.pr?.state === "merged") return <span className="swl-st merged">✦ #{data.pr.number}</span>
  if (look.cls === "done") return <span className="swl-st done">✓ {look.label}</span>
  if (data.pr) return <span className="swl-st idle">#{data.pr.number}</span>
  return <span className="swl-st idle">{data.age ?? ""}</span>
}

/** A session as a ticket: engine bar and glyph, title, status pill, and a line of where it is and what it last did. */
export function RailRow({ data, mode, locale }: RowProps) {
  const w = words(locale)
  const look = statusLook(data.statusKind, w)
  const sessions = data.sessions ?? []
  const peers = sessions.filter((s) => s.repo === data.repo)
  const at = peers.findIndex((s) => s.id === data.id)
  const num = at >= 0 ? String(at + 1).padStart(2, "0") : ""
  let last: Activity | undefined
  for (const e of data.activity ?? []) if (e.sessionId === data.id && e.kind.startsWith("tool")) last = e
  const where = data.worktree || data.branch || repoName(data.repo)
  const did = last ? `${toolName(last.detail)}${last.summary ? ` ${basename(last.summary)}` : ""}` : ""
  const style = {
    "--sw-eng": data.engineColor ?? "var(--sw-muted)",
    marginLeft: 9 + data.depth * 12,
    width: `calc(100% - ${18 + data.depth * 12}px)`,
  } as CSSProperties
  const ctx = data.selected ? data.context : null
  const diff = data.diffStats
  // The selected ticket's stub: only the numbers Rove has for it.
  const stub = data.selected
    ? [
        data.age && (
          <span key="age" className="swl-stub-cell">
            <span>◷</span>
            {data.age}
          </span>
        ),
        ctx && ctx.used > 0 && (
          <span key="ctx" className="swl-stub-cell">
            <span>⚡</span>
            {tokens(ctx.used)}
          </span>
        ),
        diff && (diff.added > 0 || diff.removed > 0) && (
          <span key="diff" className="swl-stub-cell" style={{ color: "var(--sw-success)" }}>
            +{diff.added} <span style={{ color: "var(--sw-error)", margin: 0 }}>−{diff.removed}</span>
          </span>
        ),
      ].filter(Boolean)
    : []
  return (
    <button
      type="button"
      className={`swl-ticket st-${look.cls} ${data.stale ? "stale" : ""}`}
      aria-current={data.selected}
      style={style}
      onClick={data.onSelect}
      onContextMenu={data.onMenu}
      {...root(mode)}
    >
      <Css />
      <span className="swl-tmain">
        <span className="swl-eng" title={data.engineName}>
          {engineGlyph(data)}
        </span>
        <span className="swl-tinfo">
          <span className="swl-ttitle" style={{ display: "block" }}>
            {data.title}
          </span>
          <span className="swl-tsub">
            {num && <span className="num">{num}</span>}
            <span className="wt">
              {where}
              {did && ` · ${did}`}
            </span>
          </span>
        </span>
        <StatusPill data={data} w={w} />
      </span>
      {stub.length > 0 && (
        <span className="swl-stub" style={{ display: "block" }}>
          <span className="swl-stub-grid" style={{ gridTemplateColumns: `repeat(${stub.length}, 1fr)` }}>
            {stub}
          </span>
        </span>
      )}
    </button>
  )
}

interface FooterProps extends Common {
  readonly data: {
    readonly unreadCount: number
    readonly settingsLabel: string
    readonly usageSummary: string
    readonly usage?: readonly {
      readonly label: string
      readonly pct: number | null
      readonly tone: string
      readonly engineId?: string
      readonly window?: string
    }[]
    readonly onOpenSettings: () => void
    readonly onOpenInbox: () => void
  }
}

/** One quota bar per engine: its fullest window. */
type Usage = FooterProps["data"]["usage"]

/** One quota bar per engine: its fullest window. */
export function Quotas({ usage, onOpen }: { usage: Usage; onOpen: () => void }) {
  const best = new Map<string, { label: string; pct: number; window?: string }>()
  for (const u of usage ?? []) {
    if (u.pct === null) continue
    const key = u.engineId ?? u.label
    const had = best.get(key)
    if (!had || u.pct > had.pct) best.set(key, { label: u.engineId ?? u.label, pct: u.pct, window: u.window })
  }
  return (
    <>
      {[...best.entries()].map(([key, u]) => {
        const color = /claude|codex|gemini/.test(key)
          ? `var(--sw-${key.match(/claude|codex|gemini/)?.[0]})`
          : "var(--sw-muted)"
        return (
          <button type="button" key={key} className="swl-quota" title={u.window} onClick={onOpen}>
            <span className="ql" style={{ color }}>
              {u.label.charAt(0).toUpperCase() + u.label.slice(1)}
            </span>
            <span className="bar">
              <i style={{ width: `${Math.min(100, u.pct)}%`, background: color }} />
            </span>
            <span className="qv">{Math.round(u.pct)}%</span>
          </button>
        )
      })}
    </>
  )
}

export function RailFooter({ data, mode }: FooterProps) {
  const any = (data.usage ?? []).some((u) => u.pct !== null)
  return (
    <div className="swl-rfoot" {...root(mode)}>
      <Css />
      <Quotas usage={data.usage} onOpen={data.onOpenSettings} />
      <div className="swl-rfoot-row">
        <button type="button" onClick={data.onOpenSettings}>
          ⚙ {data.settingsLabel}
        </button>
        {data.unreadCount > 0 && (
          <button type="button" onClick={data.onOpenInbox}>
            ✉ {data.unreadCount}
          </button>
        )}
        {!any && <span>{data.usageSummary}</span>}
      </div>
    </div>
  )
}
