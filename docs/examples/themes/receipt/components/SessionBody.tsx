import type React from "react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { type Entry, Transcript } from "./Transcript.tsx"
import { setCentreView, useCentreView } from "./paper.tsx"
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
    readonly narrow: boolean
    readonly onSend: (text: string) => void
    readonly transcript?: readonly Entry[]
  }
  readonly defaultNode: React.ReactNode
  readonly locale: string
}

// ponytail: draws the last 80 messages; a virtual list if a long session's log gets slow.
const SHOWN = 80

/** The centre: the conversation printed as a teletype log, or the real terminal, inside one framed shell. */
export default function SessionBody({ data, defaultNode, locale }: BodyProps) {
  const w = words(locale)
  const view = useCentreView()
  const [draft, setDraft] = useState("")
  const log = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const entries = data.transcript ?? []
  const shown = entries.slice(-SHOWN)
  const running = data.statusKind === "running"
  const last = entries.at(-1)?.index ?? -1

  // Follow the bottom while the reader is there, as a terminal does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message, a view switch or another session is what triggers the follow
  useLayoutEffect(() => {
    const el = log.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [last, view, data.taskId])
  // biome-ignore lint/correctness/useExhaustiveDependencies: opening another session is the trigger to pin to the bottom again
  useEffect(() => {
    pinned.current = true
  }, [data.taskId])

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
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    data.onSend(text)
    setDraft("")
    pinned.current = true
  }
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
        {/* The terminal stays mounted under the log, so switching back does not restart its stream. */}
        <div className="rc-term" hidden={view !== "terminal"}>
          {defaultNode}
        </div>
        {view === "log" && (
          <div
            className="rc-log"
            ref={log}
            onScroll={(e) => {
              const el = e.currentTarget
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
            }}
          >
            {entries.length > SHOWN && <div className="rc-earlier">{w("earlier", { n: entries.length - SHOWN })}</div>}
            {entries.length === 0 && <div className="rc-empty">{w("emptyLog")}</div>}
            <Transcript entries={shown} running={running} thinkingLabel={w("thinking")} />
            {running && (
              <div className="rc-cursor">
                <span>{w("working_now", { engine: data.engineName ?? "agent" })}</span>
                <span className="rc-caret" />
              </div>
            )}
          </div>
        )}
        {view === "log" && (
          <form className="rc-composer" onSubmit={send}>
            <span className="chev">❯</span>
            <input
              value={draft}
              placeholder={w("composer")}
              aria-label={w("composer")}
              onChange={(e) => setDraft(e.currentTarget.value)}
            />
            <button type="submit" className="rc-send" disabled={!draft.trim()}>
              {w("send")}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
