import { ui } from "@rove/theme"
import type React from "react"
import { useState } from "react"
import type { ChangedFile } from "./Inspector.tsx"
import type { Check } from "./LineMap.tsx"
import MapPane from "./MapPane.tsx"
import { MAP_VIEW } from "./PhoneTop.tsx"
import {
  type Activity,
  type Commit,
  type Mode,
  type Pr,
  SIG_DOT,
  type Session,
  Style,
  glyph,
  lineCodes,
  pickStation,
  root,
  short,
  signal,
  useStation,
  words,
} from "./shared.tsx"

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
    readonly decisions?: readonly Decision[]
    readonly onShowView?: (kind: string) => void
    readonly packageView?: string | null
    readonly files?: readonly ChangedFile[]
    readonly checks?: readonly Check[]
    readonly activity?: readonly Activity[]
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

/**
 * The driver's cab: line badge header, the stop strip of real commits, then Rove's own transcript restyled as
 * the dispatch log (or the terminal), the held signal for an open decision, and Rove's composer as "depart".
 */
export default function Cab({ data, defaultNode, mode, locale }: Props) {
  const t = words(locale)
  const [view, setView] = useState(lastView)
  const me = data.sessions?.find((s) => s.id === data.taskId)
  const pr: Pr | undefined = me?.pr
  const code = lineCodes(data.sessions).get(data.taskId) ?? "·"
  const sig = signal(data.statusKind, pr)
  const eng = data.engineColor ?? "var(--sw-idle)"
  const commits = [...(data.commits ?? [])].reverse()
  const station = useStation(data.taskId)
  const now = station ?? (commits.length ? commits.length - 1 : null)
  const live = sig === "run"

  const pick = (v: "log" | "term") => {
    lastView = v
    setView(v)
  }
  const held = data.decisions?.find((decision) => decision.sessionId === data.taskId)

  if (data.narrow && data.packageView === MAP_VIEW)
    return (
      <MapPane
        taskId={data.taskId}
        title={data.title}
        engineColor={data.engineColor}
        statusKind={data.statusKind}
        sessions={data.sessions ?? []}
        commits={data.commits ?? []}
        files={data.files ?? []}
        checks={data.checks ?? []}
        activity={data.activity ?? []}
        mode={mode}
        locale={locale}
        onOpenDiff={data.onShowView ? () => data.onShowView?.("diff") : undefined}
      />
    )
  // Rove's phone terminal brings its own composer: under it the cab draws none.
  const composer = !(data.narrow && view === "term")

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
          <div className="sw-log">
            <ui.Transcript taskId={data.taskId} show={{ thinking: true, output: true, duration: true, edits: true }} />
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
          <ui.Decision decision={held} />
        </div>
      )}
      <div className={`sw-aurora ${live ? "on" : ""}`} />
      {composer && (
        <div className="sw-composer">
          <span className="sw-glyph">❯</span>
          <ui.Composer
            taskId={data.taskId}
            placeholder={data.narrow ? t.placeholderShort : t.placeholder}
            sendLabel={t.depart}
          />
        </div>
      )}
    </div>
  )
}
