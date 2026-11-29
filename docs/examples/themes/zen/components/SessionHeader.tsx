import React from "react"
import { Css, Dot, setView, statusWord, useView, words, zenStatus } from "./shared.tsx"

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
    readonly narrow?: boolean
    readonly packageView?: string | null
    readonly onPackageView?: (view: string | null) => void
    readonly onShowView?: (kind: string) => void
    readonly view?: string
    readonly tabs: readonly { id: string; label: string; active: boolean }[]
    readonly onSelectTab: (tabId: string) => void
    readonly sessions?: readonly { id: string; pr?: { state: string } }[]
  }
}

/** A serif-numbered title, the state as a word, repo · branch · model, and the Transcript | Terminal switch. */
export default function SessionHeader({ data, locale }: Props) {
  const w = words(locale)
  const view = useView()
  // On a phone, Rove's own views (Files, Diff…) or the garden can fill the pane: then neither switch is pressed.
  const away = !!data.packageView || (!!data.narrow && !!data.view && data.view !== "terminal")
  // On a phone 对话 or 终端 also leaves whatever Rove view or package view fills the pane.
  const show = (next: "transcript" | "terminal") => {
    setView(next)
    if (data.narrow) data.onShowView?.("terminal")
  }
  const at = data.sessions?.findIndex((s) => s.id === data.taskId) ?? -1
  const status = zenStatus(data.statusKind, data.sessions?.[at]?.pr?.state)
  return (
    <div className={`zen-root zen-head${data.narrow ? " zen-narrow" : ""}`}>
      <Css />
      <div className="zen-head-left">
        <Dot status={status} color={status === "error" ? "var(--z-err)" : data.engineColor} />
        {at >= 0 && <span className="zen-idx">{String(at + 1).padStart(2, "0")}</span>}
        <h1 className="zen-h1" title={data.title}>
          {data.title}
        </h1>
        <span className="zen-state" data-status={status}>
          {statusWord(w, status)}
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
                {i === 0 ? w.terminal : `${i + 1}`}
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
      </div>
    </div>
  )
}
