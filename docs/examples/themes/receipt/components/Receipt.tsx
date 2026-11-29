import type React from "react"
import { useState } from "react"
import { Css, STATUS } from "./paper.tsx"

interface ReceiptProps {
  readonly data: {
    readonly taskId: string
    readonly index: number
    readonly title: string
    readonly branch?: string
    readonly repo?: string
    readonly engineName?: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly diffStats?: { readonly added: number; readonly removed: number }
    readonly todos?: { readonly done: number; readonly total: number }
    readonly pr?: { readonly number: number; readonly state: string }
    readonly commits?: readonly { readonly sha: string; readonly subject: string }[]
  }
  readonly defaultNode: React.ReactNode
  readonly mode: "dark" | "light"
}

function Line({ k, v, color }: { k: string; v: React.ReactNode; color?: string }) {
  return (
    <div className="rc-line">
      <span className="rc-k">{k}</span>
      <span className="rc-lead" />
      <span className="rc-v" style={{ color }}>
        {v}
      </span>
    </div>
  )
}

/** The session id as bars: each character sets one bar's width, so every session prints its own code. */
function Barcode({ id }: { id: string }) {
  return (
    <div>
      <div className="rc-bars" aria-hidden="true">
        {[...id].map((ch, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a bar's place is its identity
          <i key={i} style={{ width: 1 + (ch.charCodeAt(0) % 3), marginRight: ch.charCodeAt(0) % 2 }} />
        ))}
      </div>
      <div className="rc-id">{id.slice(-10)}</div>
    </div>
  )
}

/** The selected session printed as a receipt above the panel: one line per commit, then the totals and a stamp. */
export default function Receipt({ data, defaultNode, mode }: ReceiptProps) {
  const [open, setOpen] = useState(true)
  const status = STATUS[data.statusKind] ?? STATUS.idle
  const commits = [...(data.commits ?? [])].reverse()
  // Till paper: near white by day, a shade up from the pane by night.
  const paper = mode === "light" ? "#fffdf8" : "color-mix(in srgb, var(--ink) 8%, var(--surface))"
  // The panel can show several columns; one receipt is enough.
  if (data.index > 0) return defaultNode
  return (
    <div className="rc-panel">
      <Css />
      <div className="rc-well">
        <button type="button" className="rc-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>Session receipt</span>
          <span>{open ? "fold ▴" : "print ▾"}</span>
        </button>
        {open && (
          <div className="rc-sheet" key={data.taskId}>
            <div className="rc-paper" style={{ "--rc-paper": paper } as React.CSSProperties}>
              <div className="rc-brand">ROVE</div>
              <div className="rc-sub">session receipt{data.repo ? ` · ${data.repo}` : ""}</div>
              <div className="rc-rule" />
              <Line k="session" v={data.title} />
              {data.branch && <Line k="branch" v={data.branch} />}
              {data.engineName && <Line k="engine" v={data.engineName} color={data.engineColor} />}
              <div className="rc-rule" />
              {commits.length === 0 && <div className="rc-sub">no commits yet</div>}
              {commits.map((commit, i) => (
                <div className="rc-line" key={commit.sha}>
                  <span className="rc-sha">{String(i + 1).padStart(2, "0")}</span>
                  <span className="rc-subject">{commit.subject}</span>
                  <span className="rc-lead" />
                  <span className="rc-sha">{commit.sha}</span>
                </div>
              ))}
              {data.diffStats && <Line k="not committed" v={`+${data.diffStats.added} / −${data.diffStats.removed}`} />}
              <div className="rc-rule is-solid" />
              {data.todos && <Line k="todos" v={`${data.todos.done} / ${data.todos.total}`} />}
              {data.pr && <Line k="pull request" v={`#${data.pr.number} ${data.pr.state}`} />}
              <div className="rc-line rc-total">
                <span>COMMITS</span>
                <span className="rc-lead" />
                <span>{commits.length}</span>
              </div>
              <div className="rc-foot">
                <span className="rc-stamp" style={{ color: status.color }}>
                  {status.label}
                </span>
                <Barcode id={data.taskId} />
              </div>
            </div>
          </div>
        )}
      </div>
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>{defaultNode}</div>
    </div>
  )
}
