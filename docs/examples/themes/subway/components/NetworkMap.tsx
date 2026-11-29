import { type Session, type Words, clip, prColor, signal, zones } from "./shared.tsx"

interface Props {
  readonly t: Words
  readonly sessions: readonly Session[]
  readonly codes: Map<string, string>
}

const W = 596
const ROW = 22
const HEAD = 26
const CAP = 12

/** Every session on one plate: a trunk per workspace zone, a line per session with a dot per commit ahead and its PR. */
export default function NetworkMap({ t, sessions, codes }: Props) {
  const zs = zones(sessions)
  let y = 56
  // At most CAP labelled lines, the selected one always among them; each zone folds the rest into "+N".
  const shown = new Set([...sessions.filter((s) => s.selected), ...sessions].slice(0, CAP).map((s) => s.id))
  const blocks = zs.map((repo, zi) => {
    const all = sessions.filter((s) => (s.repo ?? "") === repo)
    const list = all.filter((s) => shown.has(s.id))
    const more = all.length - list.length
    const top = y + HEAD
    y = top + (list.length + (more ? 1 : 0)) * ROW + 8
    return { repo, zi, list, more, top }
  })
  const height = Math.max(420, y + 40)
  return (
    <svg
      className="sw-svg"
      viewBox={`0 0 ${W} ${height}`}
      style={{ height: "auto" }}
      role="img"
      aria-label={t.netSign(sessions.length)}
    >
      {blocks.map(({ repo, zi, list, more, top }) => (
        <g key={repo || "~"}>
          <text x="40" y={top - 12} fontFamily="var(--sw-mono)" fontSize="9.5" fontWeight="800" fill="var(--map-muted)">
            ZONE {String.fromCharCode(65 + (zi % 26))} · {clip((repo || "—").toUpperCase(), 40)}
          </text>
          <line
            x1="62"
            y1={top - 4}
            x2="62"
            y2={top + Math.max(0, list.length + (more ? 1 : 0) - 1) * ROW + 4}
            stroke="var(--map-trunk)"
            strokeWidth="5"
            strokeLinecap="round"
          />
          {list.map((s, i) => {
            const ly = top + i * ROW
            const col = s.engineColor ?? "var(--map-muted)"
            const sig = signal(s.statusKind, s.pr)
            const ahead = Math.min(s.ahead ?? 0, 8)
            const x1 = 98
            const x2 = Math.min(540, 250 + Math.max(ahead, 1) * 34)
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the rail is the keyboard path to a session
              <g key={s.id} className="sw-hit sw-line" onClick={s.onSelect}>
                <title>{`${codes.get(s.id) ?? ""} · ${s.title} · ${t.status[sig]}${s.branch ? ` · ${s.branch}` : ""}`}</title>
                <rect x="40" y={ly - 10} width={W - 60} height={ROW - 2} fill="transparent" />
                {s.selected && (
                  <path
                    d={`M 62 ${ly} L ${x2} ${ly}`}
                    stroke={col}
                    strokeWidth="10"
                    opacity="0.22"
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={`M 62 ${ly} L ${x2} ${ly}`}
                  stroke={col}
                  strokeWidth={s.selected ? 5 : 3.2}
                  strokeLinecap="round"
                  strokeDasharray={sig === "idle" ? "5 4" : undefined}
                />
                <circle
                  cx={x1 - 20}
                  cy={ly}
                  r="9.5"
                  fill={col}
                  stroke={s.selected ? "var(--map-ink)" : "var(--map-station)"}
                  strokeWidth={s.selected ? 2.2 : 1.5}
                />
                <text
                  x={x1 - 20}
                  y={ly + 3}
                  textAnchor="middle"
                  fontFamily="var(--sw-mono)"
                  fontSize="8"
                  fontWeight="900"
                  fill="#111"
                >
                  {codes.get(s.id) ?? ""}
                </text>
                <text
                  x={x1}
                  y={ly - 5}
                  fontFamily="var(--sw-sans)"
                  fontSize="9"
                  fontWeight={s.selected ? 800 : 600}
                  fill="var(--map-ink)"
                >
                  {clip(s.title, 24)}
                </text>
                {Array.from({ length: ahead }, (_, k) => 250 + (k + 1) * 34 - 17).map((cx) => (
                  <circle
                    key={cx}
                    cx={cx}
                    cy={ly}
                    r={s.selected ? 4.5 : 3.5}
                    fill="var(--map-station)"
                    stroke={col}
                    strokeWidth="2"
                  />
                ))}
                {sig !== "idle" && (
                  <circle
                    cx={x2}
                    cy={ly}
                    r="3.5"
                    fill={`var(--sw-${sig === "done" ? "info" : sig === "run" ? "run" : sig})`}
                  />
                )}
                {s.pr && (
                  <>
                    <circle
                      cx={x2 + 12}
                      cy={ly}
                      r="6.5"
                      fill="var(--map-station)"
                      stroke={prColor(s.pr)}
                      strokeWidth="2.5"
                    />
                    <text
                      x={x2 + 24}
                      y={ly + 3.5}
                      fontFamily="var(--sw-mono)"
                      fontSize="9"
                      fontWeight="700"
                      fill="var(--map-muted)"
                    >
                      #{s.pr.number}
                    </text>
                  </>
                )}
              </g>
            )
          })}
          {more > 0 && (
            <text
              x="78"
              y={top + list.length * ROW + 3.5}
              fontFamily="var(--sw-mono)"
              fontSize="9.5"
              fontWeight="700"
              fill="var(--map-muted)"
            >
              +{t.linesCount(more)}
            </text>
          )}
        </g>
      ))}
    </svg>
  )
}
