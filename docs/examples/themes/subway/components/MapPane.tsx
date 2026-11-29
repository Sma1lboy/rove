import type React from "react"
import { useState } from "react"
import Inspector, { type ChangedFile } from "./Inspector.tsx"
import LineMap, { type Check } from "./LineMap.tsx"
import NetworkMap from "./NetworkMap.tsx"
import {
  type Activity,
  type Commit,
  type Mode,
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
  readonly taskId: string
  readonly title: string
  readonly engineColor?: string
  readonly statusKind: string
  readonly sessions: readonly Session[]
  /** Newest first, as the data carries them. */
  readonly commits: readonly Commit[]
  readonly files: readonly ChangedFile[]
  readonly checks: readonly Check[]
  readonly activity: readonly Activity[]
  readonly mode: Mode
  readonly locale: string
  readonly onOpenDiff?: () => void
}

/** The phone's line-map tab: the right column's map plate, its legend and the station board, stacked to scroll. */
export default function MapPane(p: Props) {
  const t = words(p.locale)
  const [net, setNet] = useState(false)
  const codes = lineCodes(p.sessions)
  const me = p.sessions.find((s) => s.id === p.taskId)
  const code = codes.get(p.taskId) ?? "·"
  const eng = p.engineColor ?? "var(--sw-idle)"
  const sig = signal(p.statusKind, me?.pr)
  const commits = [...p.commits].reverse()
  const station = useStation(p.taskId)
  const repo = me?.repo ?? ""
  return (
    <div {...root(p.mode, "sw-mappane")} style={{ "--eng": eng } as React.CSSProperties}>
      <Style />
      <div className="sw-stagewrap">
        <div className={`sw-stage ${net ? "scroll" : ""}`}>
          <div className="sw-ovtop">
            <span className="sw-sign">
              <i style={{ background: net ? "var(--sw-run)" : eng }} />
              {net ? t.netSign(p.sessions.length) : t.mapSign(code, repo || "—")}
            </span>
            <button type="button" className="sw-minibtn" onClick={() => setNet(!net)}>
              {net ? t.toLine : t.toNet}
            </button>
          </div>
          {net ? (
            <NetworkMap t={t} sessions={p.sessions} codes={codes} />
          ) : (
            <LineMap
              t={t}
              code={code}
              codes={codes}
              eng={eng}
              sig={sig}
              repo={repo}
              baseRef={me?.baseRef}
              commits={commits}
              diff={me?.diffStats}
              pr={me?.pr}
              checks={p.checks}
              siblings={p.sessions.filter((s) => s.id !== p.taskId && (s.repo ?? "") === repo)}
              station={station}
              onPick={(at) => pickStation(p.taskId, at)}
            />
          )}
        </div>
      </div>
      {!net && (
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
      )}
      <Inspector
        t={t}
        code={code}
        codes={codes}
        eng={eng}
        title={p.title}
        sig={sig}
        commits={commits}
        station={station}
        pr={me?.pr}
        checks={p.checks}
        files={p.files}
        activity={p.activity}
        sessions={p.sessions}
        onOpenDiff={p.onOpenDiff}
      />
    </div>
  )
}
