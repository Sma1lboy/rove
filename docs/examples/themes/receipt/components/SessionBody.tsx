import { ui } from "@rove/theme"
import type React from "react"
import { Feed } from "./Feed.tsx"
import type { ReceiptData } from "./Receipt.tsx"
import { FEED_VIEW, setCentreView, useCentreView } from "./paper.tsx"
import { Css } from "./style.tsx"
import { words } from "./words.ts"

interface BodyProps {
  readonly data: {
    readonly taskId: string
    readonly title: string
    readonly branch?: string
    readonly repo?: string
    readonly worktree?: string
    readonly engineName?: string
    readonly engineColor?: string
    readonly model?: string
    readonly statusKind: string
    readonly activeTab?: string
    readonly narrow?: boolean
    readonly packageView?: string | null
  } & ReceiptData
  readonly defaultNode: React.ReactNode
  readonly locale: string
}

/** What the log shows under each entry: the receipt look prints thinking, output, durations and edits. */
const SHOW = { thinking: true, output: true, duration: true, edits: true, open: true }

/** The centre: Rove's transcript restyled as a teletype log, or the real terminal, inside one framed shell. */
export default function SessionBody({ data, defaultNode, locale }: BodyProps) {
  const w = words(locale)
  const view = useCentreView()
  // On a phone the bottom tabs pick the pane: the feed is the package's own (Rove draws its own views itself).
  if (data.narrow && data.packageView === FEED_VIEW)
    return (
      <div className="rc-root rc-panel rc-pfeed">
        <Css />
        <Feed data={data} locale={locale} />
      </div>
    )
  const running = data.statusKind === "running"
  const banner =
    data.statusKind === "needs-input"
      ? { cls: "wait", text: w("waiting_now") }
      : data.statusKind === "attention"
        ? { cls: "err", text: w("attention_now") }
        : null
  const where = [(data.worktree || data.repo) && `~/${data.worktree ?? data.repo}`, data.branch]
    .filter(Boolean)
    .join(" · ")
  const meta = [data.activeTab, data.engineName?.toUpperCase(), data.model].filter(Boolean).join(" · ")
  return (
    <div
      className="rc-root rc-body"
      style={{ "--rc-eng-cur": data.engineColor ?? "var(--accent)" } as React.CSSProperties}
    >
      <Css />
      {banner && view === "log" && (
        <div className={`rc-banner ${banner.cls}`}>
          <span>{banner.text}</span>
          <button type="button" onClick={() => setCentreView("terminal")}>
            {w("toTerminal")}
          </button>
        </div>
      )}
      <div className="rc-shell">
        <div className="rc-sub rc-tnum">
          <span className="rc-dots">
            <i />
            <i />
            <i />
            <span>{where || data.title}</span>
          </span>
          <span>{meta}</span>
        </div>
        {view === "log" && (
          <div className="rc-log">
            <ui.Transcript taskId={data.taskId} show={SHOW} />
          </div>
        )}
        {view === "log" && running && (
          <div className="rc-cursor">
            <span>{w("working_now", { engine: data.engineName ?? "agent" })}</span>
            <span className="rc-caret" />
          </div>
        )}
        {view === "log" && (
          <div className="rc-composer">
            <span className="chev" aria-hidden="true">
              ❯
            </span>
            <ui.Composer
              taskId={data.taskId}
              placeholder={w(data.narrow ? "composerShort" : "composer")}
              sendLabel={w("send")}
            />
          </div>
        )}
        {/* The terminal stays mounted, after the log and its composer, so switching back does not restart its stream. */}
        <div className="rc-term" hidden={view !== "terminal"}>
          {defaultNode}
        </div>
      </div>
    </div>
  )
}
