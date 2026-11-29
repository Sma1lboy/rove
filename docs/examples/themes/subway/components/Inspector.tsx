import type { Check } from "./LineMap.tsx"
import { type Activity, type Commit, type Pr, type Session, type Words, hhmm, took, toolName } from "./shared.tsx"

export interface ChangedFile {
  readonly path: string
  readonly added: number
  readonly removed: number
  readonly status: string
}

interface Props {
  readonly t: Words
  readonly code: string
  readonly codes: Map<string, string>
  readonly eng: string
  readonly title: string
  readonly sig: string
  /** Oldest first. */
  readonly commits: readonly Commit[]
  readonly station: number | "pr" | null
  readonly pr?: Pr
  readonly checks: readonly Check[]
  readonly files: readonly ChangedFile[]
  readonly activity: readonly Activity[]
  readonly sessions: readonly Session[]
  /** Absent where Rove's Diff view can't be opened (the phone's session body). */
  readonly onOpenDiff?: () => void
}

const dur = (ms: number | null): string =>
  ms === null ? "" : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)}m`

/** The station board under the map: the picked station, the PR interchange with its checks, the changed files and the dispatch log. */
export default function Inspector(p: Props) {
  const { t } = p
  const isPr = p.station === "pr" && p.pr
  const at = typeof p.station === "number" ? p.station : p.commits.length - 1
  const commit = !isPr ? p.commits[at] : undefined
  const files = [...p.files].sort((a, b) => b.added + b.removed - (a.added + a.removed)).slice(0, 8)
  const max = Math.max(1, ...files.map((f) => f.added + f.removed))
  const added = p.files.reduce((n, f) => n + f.added, 0)
  const removed = p.files.reduce((n, f) => n + f.removed, 0)
  const log = [...p.activity].sort((a, b) => b.at - a.at).slice(0, 3)
  const failing = p.checks.some((c) => c.state === "fail")
  return (
    <div className="sw-dock">
      <div className="sw-ihead">
        {isPr && p.pr ? (
          <>
            <span className="sw-code" style={{ background: "var(--sw-merged)" }}>
              PR #{p.pr.number}
            </span>
            <span className="sw-ititle">{p.title}</span>
            <span className="sw-isha">{p.pr.state.toUpperCase()}</span>
          </>
        ) : commit ? (
          <>
            <span className="sw-code" style={{ background: p.eng }}>
              {p.code}-{String(at + 1).padStart(2, "0")}
            </span>
            <span className="sw-ititle" title={commit.subject}>
              {commit.subject}
            </span>
            <span className="sw-isha">
              {commit.sha.slice(0, 7)}
              {commit.at ? ` · ${hhmm(commit.at)}` : ""}
            </span>
          </>
        ) : (
          <>
            <span className="sw-code" style={{ background: p.eng }}>
              {p.code}
            </span>
            <span className="sw-ititle">{p.title}</span>
          </>
        )}
        {(added > 0 || removed > 0) && (
          <span className="sw-idelta">
            <span className="sw-a">+{added}</span>
            <span className="sw-r">−{removed}</span>
          </span>
        )}
      </div>
      <div className="sw-ibody">
        {p.pr && (
          <div className={`sw-prcard ${failing ? "err" : ""}`}>
            <div className="sw-prhead">
              <b>{t.prHub(p.pr.number)}</b>
              <span>{p.title}</span>
            </div>
            <div className="sw-checks">
              {p.checks.length === 0 && <span className="sw-fstat">{t.noChecks}</span>}
              {p.checks.map((c) => (
                <a key={c.name} className="sw-check" href={c.url} target="_blank" rel="noreferrer">
                  <i className={`sw-light ${c.state}`} />
                  {c.name} <span style={{ color: "var(--sw-ink3)" }}>{dur(c.durationMs) || c.state}</span>
                </a>
              ))}
              {p.pr.url && (
                <a className="sw-prlink" href={p.pr.url} target="_blank" rel="noreferrer">
                  {t.openPr}
                </a>
              )}
            </div>
          </div>
        )}
        <div className="sw-fhead">{files.length ? t.filesHead(p.files.length) : t.noFiles}</div>
        <div className="sw-files">
          {files.map((f) => (
            <button
              type="button"
              key={f.path}
              className="sw-file"
              title={f.path}
              disabled={!p.onOpenDiff}
              onClick={p.onOpenDiff}
            >
              <span className="sw-fpath">
                <bdi>{f.path}</bdi>
              </span>
              <span className="sw-fstat">
                <span className="sw-a">+{f.added}</span>
                <span className="sw-r">−{f.removed}</span>
              </span>
              <span className="sw-dbar">
                <i className="sw-a" style={{ width: `${Math.round((f.added / max) * 100)}%` }} />
                <i className="sw-r" style={{ width: `${Math.round((f.removed / max) * 100)}%` }} />
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="sw-dlog">
        {log.length === 0 && <div className="sw-drow">{t.noLog}</div>}
        {log.map((e) => {
          const s = p.sessions.find((x) => x.id === e.sessionId)
          return (
            <button
              type="button"
              key={`${e.sessionId}:${e.at}:${e.detail}`}
              className="sw-drow"
              onClick={() => s?.onSelect()}
            >
              <span className="sw-dtm">{hhmm(e.at)}</span>
              <span className="sw-dtag" style={{ background: s?.engineColor ?? "var(--sw-idle)" }}>
                {p.codes.get(e.sessionId) ?? "·"}
              </span>
              <span>
                {e.kind === "tool-failed" ? "✕ " : ""}
                {e.kind.startsWith("tool") ? toolName(e.detail) : e.detail || e.kind}
                {e.summary ? ` ${e.summary}` : ""}
                {took(e.at, e.endedAt) ? ` · ${took(e.at, e.endedAt)}` : ""}
                {s ? ` · ${s.title}` : ""}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
