import type React from "react"
import { useEffect, useState } from "react"
import Inspector, { type ChangedFile } from "./Inspector.tsx"
import LineMap, { type Check } from "./LineMap.tsx"
import NetworkMap from "./NetworkMap.tsx"
import {
  type Activity,
  type Commit,
  type Diff,
  type Mode,
  type Pr,
  type Session,
  Style,
  lineCodes,
  pickStation,
  root,
  signal,
  useStation,
  words,
} from "./shared.tsx"

interface Props {
  readonly data: {
    readonly taskId: string
    readonly title: string
    readonly branch?: string
    readonly repo?: string
    readonly engineColor?: string
    readonly statusKind: string
    readonly diffStats?: Diff
    readonly pr?: Pr
    readonly views: readonly { readonly kind: string; readonly title: string; readonly open: boolean }[]
    readonly onShowView: (kind: string) => void
    readonly sessions?: readonly Session[]
    readonly commits?: readonly Commit[]
    readonly files?: readonly ChangedFile[]
    readonly checks?: readonly Check[]
    readonly activity?: readonly Activity[]
  }
  readonly defaultNode: React.ReactNode
  readonly mode: Mode
  readonly locale: string
}

// The tab outlives a switch to another line, as the mockup's does.
let lastTab = "map"

/** The right column: the line map and the network map first, then Rove's own views as further tabs. */
export default function Panel({ data, defaultNode, mode, locale }: Props) {
  const t = words(locale)
  const [tab, setTabState] = useState(lastTab)
  const setTab = (next: string) => {
    lastTab = next
    setTabState(next)
  }
  const sessions = data.sessions ?? []
  const codes = lineCodes(sessions)
  const me = sessions.find((s) => s.id === data.taskId)
  const code = codes.get(data.taskId) ?? "·"
  const eng = data.engineColor ?? "var(--sw-idle)"
  const sig = signal(data.statusKind, data.pr)
  const commits = [...(data.commits ?? [])].reverse()
  const station = useStation(data.taskId)
  const repo = data.repo ?? me?.repo ?? ""
  const files = data.files ?? []
  const added = files.reduce((n, f) => n + f.added, 0)
  const isMap = tab === "map" || tab === "net"
  const show = (kind: string) => {
    data.onShowView(kind)
    setTab(kind)
  }
  // A Rove view picked on another line opens here too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per line
  useEffect(() => {
    if (!isMap && data.views.some((v) => v.kind === tab)) data.onShowView(tab)
  }, [data.taskId])
  const label = (v: { kind: string; title: string }) =>
    v.kind === "diff" ? t.tabDiff : v.kind === "files" ? t.tabFiles : v.title

  return (
    <div {...root(mode, "sw-panel")} style={{ "--eng": eng } as React.CSSProperties}>
      <Style />
      <div className="sw-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "map"}
          className={`sw-tab ${tab === "map" ? "on" : ""}`}
          onClick={() => setTab("map")}
        >
          {t.tabMap}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "net"}
          className={`sw-tab ${tab === "net" ? "on" : ""}`}
          onClick={() => setTab("net")}
        >
          {t.tabNet} <em>{sessions.length}</em>
        </button>
        {data.views
          .filter((v) => v.kind === "diff" || v.kind === "files")
          .concat(data.views.filter((v) => v.kind !== "diff" && v.kind !== "files"))
          .map((v) => (
            <button
              type="button"
              role="tab"
              key={v.kind}
              aria-selected={tab === v.kind}
              className={`sw-tab ${tab === v.kind ? "on" : ""} ${v.kind === "diff" || v.kind === "files" ? "" : "x"}`}
              onClick={() => show(v.kind)}
            >
              {label(v)}
              {v.kind === "diff" && added > 0 && <em>+{added}</em>}
            </button>
          ))}
        {data.pr ? (
          <a
            className={`sw-prtop ${data.pr.state === "merged" ? "merged" : data.pr.state === "open" ? "open" : "other"}`}
            href={data.pr.url}
            target="_blank"
            rel="noreferrer"
          >
            ◎ PR #{data.pr.number} · {data.pr.state.toUpperCase()}
          </a>
        ) : (
          <span className="sw-prtop none">{t.noPr}</span>
        )}
      </div>

      {isMap ? (
        <div className="sw-rview">
          <div className="sw-stagewrap">
            <div className={`sw-stage ${tab === "net" ? "scroll" : ""}`}>
              <div className="sw-ovtop">
                <span className="sw-sign">
                  <i style={{ background: tab === "map" ? eng : "var(--sw-run)" }} />
                  {tab === "map" ? t.mapSign(code, repo || "—") : t.netSign(sessions.length)}
                </span>
                <button type="button" className="sw-minibtn" onClick={() => setTab(tab === "map" ? "net" : "map")}>
                  {tab === "map" ? t.toNet : t.toLine}
                </button>
              </div>
              {tab === "map" ? (
                <LineMap
                  t={t}
                  code={code}
                  codes={codes}
                  eng={eng}
                  sig={sig}
                  repo={repo}
                  baseRef={me?.baseRef}
                  commits={commits}
                  diff={data.diffStats}
                  pr={data.pr}
                  checks={data.checks ?? []}
                  siblings={sessions.filter((s) => s.id !== data.taskId && (s.repo ?? "") === repo)}
                  station={station}
                  onPick={(at) => pickStation(data.taskId, at)}
                />
              ) : (
                <NetworkMap t={t} sessions={sessions} codes={codes} />
              )}
              {tab === "map" && (
                <div className="sw-ovbot">
                  <span className="sw-legend">
                    <span>
                      <i className="sw-leg-dot" />
                      {t.legCommit}
                    </span>
                    <span>
                      <i className="sw-leg-pr" />
                      {t.legPr}
                    </span>
                    <span>
                      <i className="sw-leg-train" />
                      {t.legTrain}
                    </span>
                    <span>
                      <b style={{ color: "var(--map-trunk)" }}>━</b> {t.legTrunk}
                    </span>
                  </span>
                </div>
              )}
            </div>
          </div>
          <Inspector
            t={t}
            code={code}
            codes={codes}
            eng={eng}
            title={data.title}
            sig={sig}
            commits={commits}
            station={station}
            pr={data.pr}
            checks={data.checks ?? []}
            files={files}
            activity={data.activity ?? []}
            sessions={sessions}
            onOpenDiff={() => show("diff")}
          />
        </div>
      ) : (
        <div className="sw-host">{defaultNode}</div>
      )}
    </div>
  )
}
