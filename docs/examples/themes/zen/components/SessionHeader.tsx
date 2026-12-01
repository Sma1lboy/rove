import React from "react"
import { Css, Dot, type State, look, setView, statusWord, useView, words } from "./shared.tsx"

interface Props {
  readonly locale?: string
  readonly data: {
    readonly taskId: string
    readonly title: string
    readonly branch?: string
    readonly repo?: string
    readonly engineColor?: string
    readonly model?: string
    readonly statusKind: string
    readonly state: State
    readonly views: readonly { kind: string; title: string }[]
    readonly narrow?: boolean
    readonly onShowView?: (kind: string) => void
    readonly view?: string
    readonly tabs: readonly { id: string; label: string; active: boolean }[]
    readonly onSelectTab: (tabId: string) => void
  }
}

/** The title, its state in words, repo · branch · model, the Transcript | Terminal switch, and the ways into Rove's side views. */
export default function SessionHeader({ data, locale }: Props) {
  const w = words(locale)
  const view = useView()
  // On a phone, Rove's own views (Files, Diff…) can fill the pane: then neither switch is pressed.
  const away = !!data.narrow && !!data.view && data.view !== "terminal"
  // On a phone 对话 or 终端 also leaves whatever Rove view fills the pane.
  const show = (next: "transcript" | "terminal") => {
    setView(next)
    if (data.narrow) data.onShowView?.("terminal")
  }
  const status = look(data.state, data.statusKind)
  return (
    <div className={`zen-root zen-head${data.narrow ? " zen-narrow" : ""}`}>
      <Css />
      <div className="zen-head-left">
        <Dot status={status} color={status === "error" ? "var(--z-err)" : data.engineColor} />
        <h1 className="zen-h1" title={data.title}>
          {data.title}
        </h1>
        <span className="zen-state" data-status={status}>
          {data.statusKind === "idle" ? w[data.state] : statusWord(w, data.statusKind)}
        </span>
      </div>
      <div className="zen-meta">
        {data.repo && (
          <span className="zen-m" data-k="repo">
            {data.repo}
          </span>
        )}
        {data.branch && (
          <span className="zen-m zen-trunc" data-k="branch">
            {data.branch}
          </span>
        )}
        {data.model && (
          <span className="zen-m" data-k="model">
            {data.model}
          </span>
        )}
        <span className="zen-views">
          <button
            type="button"
            className="zen-vbtn"
            aria-pressed={!away && view === "transcript"}
            onClick={() => show("transcript")}
          >
            {w.transcript}
          </button>
          {data.tabs.length > 1 ? (
            data.tabs.map((tab, i) => (
              <button
                key={tab.id}
                type="button"
                className="zen-vbtn"
                title={tab.label}
                aria-pressed={!away && view === "terminal" && tab.active}
                onClick={() => {
                  data.onSelectTab(tab.id)
                  show("terminal")
                }}
              >
                {i === 0 ? w.terminal : tab.label}
              </button>
            ))
          ) : (
            <button
              type="button"
              className="zen-vbtn"
              aria-pressed={!away && view === "terminal"}
              onClick={() => show("terminal")}
            >
              {w.terminal}
            </button>
          )}
        </span>
        {!data.narrow && (
          <span className="zen-views zen-sideviews">
            {data.views.map((v) => (
              <button key={v.kind} type="button" className="zen-vbtn" onClick={() => data.onShowView?.(v.kind)}>
                {v.title}
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  )
}
