import React from "react"
import { SIG_COLOR, type Session, type Words, clip, prColor, signal } from "./shared.tsx"

/** The repo's other sessions under the map: a feeder off the trunk, then one short line per session. */
export default function SiblingLines({
  t,
  codes,
  sibs,
  more,
  baseX: BASE_X,
  trunkY: TRUNK_Y,
}: {
  readonly t: Words
  readonly codes: Map<string, string>
  readonly sibs: readonly Session[]
  /** Siblings left off the plate. */
  readonly more: number
  readonly baseX: number
  readonly trunkY: number
}) {
  const lastSibY = 268 + (sibs.length - 1) * 31
  return (
    <>
      {sibs.length > 0 && (
        <>
          <path
            d={`M ${BASE_X} ${TRUNK_Y} L 54 ${TRUNK_Y} Q 42 ${TRUNK_Y} 42 ${TRUNK_Y + 12} L 42 ${lastSibY - 10}`}
            fill="none"
            stroke="var(--map-trunk)"
            strokeWidth="3"
            opacity="0.35"
            strokeLinecap="round"
          />
          <text
            x="56"
            y="246"
            fontFamily="var(--sw-mono)"
            fontSize="9"
            fontWeight="800"
            fill="var(--map-muted)"
            letterSpacing="0.06em"
          >
            {t.siblings}
            {more > 0 ? ` · +${more}` : ""}
          </text>
        </>
      )}
      {sibs.map((s, i) => {
        const y = 268 + i * 31
        const col = s.engineColor ?? "var(--map-muted)"
        const ssig = signal(s.statusKind, s.pr)
        const end = s.pr ? 516 : 464
        const label = clip(s.title, 26)
        const plateW = Math.min(250, Math.max(120, label.length * 8.6 + 26))
        const pipStart = Math.max(354, 100 + plateW + 18)
        const pips = Math.min(s.ahead ?? 0, 3)
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the rail is the keyboard path to a session
          <g key={s.id} className="sw-hit sw-line" opacity="0.88" onClick={s.onSelect}>
            <title>{`${codes.get(s.id) ?? ""} · ${s.title} · ${t.status[ssig]}${s.branch ? ` · ${s.branch}` : ""}`}</title>
            <path
              d={`M 42 ${y - 12} Q 42 ${y} 54 ${y} L ${end} ${y}`}
              fill="none"
              stroke={col}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={ssig === "idle" ? "5 4" : undefined}
            />
            {Array.from({ length: pips }, (_, k) => pipStart + k * 24)
              .filter((x) => x < end - 22)
              .map((x) => (
                <circle key={x} cx={x} cy={y} r="3.5" fill="var(--map-station)" stroke={col} strokeWidth="2" />
              ))}
            <circle cx="72" cy={y} r="10.5" fill={col} stroke="var(--map-station)" strokeWidth="1.8" />
            <text
              x="72"
              y={y + 3.5}
              textAnchor="middle"
              fontFamily="var(--sw-mono)"
              fontSize="8.5"
              fontWeight="900"
              fill="#111"
            >
              {codes.get(s.id) ?? ""}
            </text>
            <rect
              x="92"
              y={y - 10}
              width={plateW}
              height="20"
              rx="5"
              fill="var(--map-plate)"
              stroke="var(--map-plate-border)"
              strokeWidth="1"
            />
            <text
              x="100"
              y={y + 3.5}
              fontFamily="var(--sw-sans)"
              fontSize="10.5"
              fontWeight="600"
              fill="var(--map-ink)"
            >
              {label}
            </text>
            {s.pr ? (
              <>
                <rect
                  x={end - 20}
                  y={y - 9}
                  width="44"
                  height="18"
                  rx="9"
                  fill="var(--map-station)"
                  stroke={prColor(s.pr)}
                  strokeWidth="2.2"
                />
                <text
                  x={end + 2}
                  y={y + 3}
                  textAnchor="middle"
                  fontFamily="var(--sw-mono)"
                  fontSize="8.5"
                  fontWeight="800"
                  fill="var(--map-ink)"
                >
                  #{s.pr.number}
                </text>
              </>
            ) : (
              <>
                <rect x={end - 24} y={y - 8.5} width="58" height="17" rx="4" fill={SIG_COLOR[ssig]} />
                <text
                  x={end + 5}
                  y={y + 3}
                  textAnchor="middle"
                  fontFamily="var(--sw-mono)"
                  fontSize="8.2"
                  fontWeight="800"
                  fill="#fff"
                >
                  {clip(t.status[ssig], 6)}
                </text>
              </>
            )}
          </g>
        )
      })}
    </>
  )
}
