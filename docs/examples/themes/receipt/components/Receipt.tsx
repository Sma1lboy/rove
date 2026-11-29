import React, { useState } from "react"
import { type Decision, DecisionSlip } from "./Decision.tsx"
import type { Entry, Tool } from "./Transcript.tsx"
import { Barcode, clock, pad2, receiptLine, status } from "./paper.tsx"
import { words } from "./words.ts"

export interface ReceiptData {
  readonly taskId: string
  readonly title: string
  readonly branch?: string
  readonly repo?: string
  readonly worktree?: string
  readonly engineName?: string
  readonly engineColor?: string
  readonly model?: string
  readonly statusKind: string
  readonly diffStats?: { readonly added: number; readonly removed: number }
  readonly pr?: { readonly number: number; readonly state: string }
  readonly transcript?: readonly Entry[]
  readonly context?: { readonly used: number; readonly window: number | null } | null
  readonly files?: readonly { readonly added: number; readonly removed: number }[]
  readonly sessions?: readonly { readonly id: string; readonly createdAt?: number }[]
  readonly decisions?: readonly Decision[]
}

const TAIL = 7

/** The selected session printed as a till receipt: one line per tool call, the totals, a stamp, a barcode, a stub. */
export function ReceiptSheet({
  data,
  tools,
  fresh,
  locale,
}: {
  data: ReceiptData
  tools: readonly (Tool & { at: number })[]
  fresh: number
  locale: string
}) {
  const w = words(locale)
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  // The stamp is the session's state, the same word and ink as its ticket in the rail.
  const st = status(data.statusKind, locale)
  // The ticket number is the session's place in the order the sessions were opened.
  const opened = [...(data.sessions ?? [])].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
  const index = opened.findIndex((s) => s.id === data.taskId)
  const ticket = index >= 0 ? pad2(index + 1) : data.taskId.slice(-4)
  const created = opened[index]?.createdAt
  const date = created ? new Date(created).toISOString().slice(0, 10) : ""
  const start = all ? 0 : Math.max(0, tools.length - TAIL)
  const files = data.files ?? []
  const net = files.length
    ? files.reduce((a, f) => ({ added: a.added + f.added, removed: a.removed + f.removed }), { added: 0, removed: 0 })
    : data.diffStats
  // A line with nothing to say is not printed.
  const changed = net && net.added + net.removed > 0 ? net : null
  const totals = tools.length > 0 || files.length > 0 || !!data.context?.used || !!changed
  return (
    <article className="rc-sheet rc-tnum" key={data.taskId}>
      <div className="rc-rcpt-brand">
        <h2>{w("receiptTitle")}</h2>
        <p>{[`TICKET #${ticket}`, date, data.engineName?.toUpperCase()].filter(Boolean).join(" · ")}</p>
      </div>
      <hr className="rc-hr" />
      <dl className="rc-kv">
        <dt>{w("session")}</dt>
        <dd title={data.title}>{data.title}</dd>
        {data.branch && (
          <>
            <dt>{w("branchK")}</dt>
            <dd title={data.branch}>{data.branch}</dd>
          </>
        )}
        {data.engineName && (
          <>
            <dt>{w("engine")}</dt>
            <dd style={{ color: data.engineColor ?? "var(--accent)", fontWeight: 700 }}>
              {[data.engineName, data.model].filter(Boolean).join(" · ")}
            </dd>
          </>
        )}
        {(data.worktree || data.repo) && (
          <>
            <dt>{data.worktree ? w("worktree") : w("repo")}</dt>
            <dd>{data.worktree ?? data.repo}</dd>
          </>
        )}
        {data.pr && (
          <>
            <dt>{w("pr")}</dt>
            <dd>
              #{data.pr.number} {data.pr.state}
            </dd>
          </>
        )}
      </dl>
      <hr className="rc-hr" />
      <div className="rc-items">
        {tools.length === 0 && <div className="rc-more">{w("noTools")}</div>}
        {start > 0 && (
          <button type="button" className="rc-more" onClick={() => setAll(true)}>
            {w("more", { n: start })}
          </button>
        )}
        {tools.slice(start).map((tool, i) => {
          const line = receiptLine(tool)
          const isOpen = open === tool.id
          return (
            <button
              type="button"
              key={tool.id}
              className={`rc-item ${start + i === fresh ? "fresh" : ""}`}
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : tool.id)}
            >
              <span className="rc-line">
                <span className="rc-time">{clock(tool.at)}</span>
                <span className={`rc-verb ${line.cls}`}>{line.verb}</span>
                <span className="rc-desc">{line.desc}</span>
                <span className="rc-leader" />
                <span className={`rc-val ${line.tone}`}>{line.val}</span>
              </span>
              {isOpen && (
                <span className="rc-detail">
                  {tool.name}
                  {tool.summary ? `\n${tool.summary}` : ""}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {totals && (
        <>
          <hr className="rc-hr" />
          <div className="rc-totals">
            {tools.length > 0 && (
              <div className="rc-tot">
                <span>{w("toolEvents")}</span>
                <span className="rc-leader" />
                <span>
                  {tools.length} {w("times")}
                </span>
              </div>
            )}
            {files.length > 0 && (
              <div className="rc-tot">
                <span>{w("files")}</span>
                <span className="rc-leader" />
                <span>{files.length}</span>
              </div>
            )}
            {!!data.context?.used && (
              <div className="rc-tot">
                <span>{w("ctxTokens")}</span>
                <span className="rc-leader" />
                <span>{data.context.used.toLocaleString("en-US")}</span>
              </div>
            )}
            {changed && (
              <div className="rc-tot grand">
                <span>{w("netDiff")}</span>
                <span className="rc-leader" />
                <span>
                  +{changed.added} / -{changed.removed}
                </span>
              </div>
            )}
          </div>
        </>
      )}
      {(data.decisions ?? [])
        .filter((d) => d.sessionId === data.taskId)
        .map((d) => (
          <DecisionSlip key={d.id} decision={d} locale={locale} />
        ))}
      <div className="rc-stamp-row">
        <div className={`rc-seal ${st.cls}`} key={data.statusKind}>
          {st.stamp}
        </div>
        <span className="rc-stamp-note">
          NO.{ticket}
          {data.repo ? ` · ${data.repo}` : ""}
        </span>
      </div>
      <div className="rc-barwrap">
        <Barcode seed={data.taskId} />
        <div className="rc-code">{data.taskId.slice(0, 16)}</div>
      </div>
      <div className="rc-claim">
        <div className="rc-claim-row">
          <span>
            {w("stub")} <b>#{ticket}</b>
          </span>
          {(data.worktree || data.branch) && (
            <span>
              {data.worktree ? "wt" : w("branch")}: <b>{data.worktree ?? data.branch}</b>
            </span>
          )}
        </div>
        <div className="rc-tear" aria-hidden="true">
          <span>✂</span>
          <span>{w("tear")}</span>
          <span>✂</span>
        </div>
      </div>
    </article>
  )
}
