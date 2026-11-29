import SiblingLines from "./SiblingLines.tsx"
import {
  type Commit,
  type Diff,
  type Pr,
  SIG_COLOR,
  type Session,
  type Words,
  clip,
  prColor,
  short,
  signal,
} from "./shared.tsx"

export interface Check {
  readonly name: string
  readonly state: "fail" | "pending" | "pass" | "skipped"
  readonly durationMs: number | null
  readonly url: string
}

interface Props {
  readonly t: Words
  readonly code: string
  readonly codes: Map<string, string>
  readonly eng: string
  readonly sig: string
  readonly repo: string
  readonly baseRef?: string
  /** Oldest first. */
  readonly commits: readonly Commit[]
  readonly diff?: Diff
  readonly pr?: Pr
  readonly checks: readonly Check[]
  readonly siblings: readonly Session[]
  readonly station: number | "pr" | null
  readonly onPick: (at: number | "pr") => void
}

const TRUNK_Y = 76
const BRANCH_Y = 178
const BASE_X = 72
const PR_X = 516
const MAX_STATIONS = 5
const CHECK_FILL: Record<string, string> = { pass: "#52c985", fail: "#ec6f74", pending: "#f0b849", skipped: "#8a8277" }

/**
 * The selected branch on the 596×420 enamel plate of the mockup: the base as the trunk, the branch leaving it at
 * 45°, one station per real commit, a dashed stretch for uncommitted work, the PR as the interchange back onto
 * the trunk, and the repo's other sessions as sibling lines below.
 */
export default function LineMap(p: Props) {
  const { t, eng } = p
  const hidden = Math.max(0, p.commits.length - MAX_STATIONS)
  const shown = p.commits.slice(hidden)
  const dirty = (p.diff?.added ?? 0) + (p.diff?.removed ?? 0) > 0
  const spanStart = 192
  const spanEnd = p.pr ? 436 : 492
  const lastStop = dirty ? spanEnd - 52 : spanEnd
  const n = shown.length
  const step = n > 1 ? (lastStop - spanStart) / (n - 1) : 0
  const xs = shown.map((_, i) =>
    n === 1 ? (dirty ? spanStart + 40 : (spanStart + spanEnd) / 2) : spanStart + i * step,
  )
  const lastX = xs.length ? xs[xs.length - 1] : 150
  // The train runs just past the last station, or at the end of the stretch still being laid.
  const headX = dirty ? spanEnd : Math.min(lastX + 30, spanEnd + 8)
  const turnout = `M ${BASE_X} ${TRUNK_Y} L 88 ${TRUNK_Y} Q 100 ${TRUNK_Y} 110 ${TRUNK_Y + 12} L 130 ${BRANCH_Y - 12} Q 140 ${BRANCH_Y} 156 ${BRANCH_Y}`
  const solid = `${turnout} L ${Math.max(156, dirty || p.pr ? lastX : headX)} ${BRANCH_Y}`
  const tail = p.pr
    ? `M ${Math.max(156, lastX)} ${BRANCH_Y} L ${spanEnd + 16} ${BRANCH_Y} Q ${spanEnd + 32} ${BRANCH_Y} ${spanEnd + 42} ${BRANCH_Y - 14} L ${PR_X - 24} ${TRUNK_Y + 12} Q ${PR_X - 14} ${TRUNK_Y} ${PR_X} ${TRUNK_Y}`
    : dirty
      ? `M ${Math.max(156, lastX)} ${BRANCH_Y} L ${spanEnd + 10} ${BRANCH_Y}`
      : ""
  const full = `${solid}${tail ? ` ${tail.replace(/^M [^L]+/, "")}` : ""}`
  const running = p.sig === "run"
  // The stretch being laid labels itself on the side the last station's plate leaves free.
  const wipY = n % 2 === 1 ? BRANCH_Y + 16 : BRANCH_Y - 46
  const trainX = dirty && n > 0 ? (lastX + headX) / 2 : headX
  const sibs = p.siblings.slice(0, 4)

  return (
    <svg
      className="sw-svg"
      viewBox="0 0 596 420"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={t.mapSign(p.code, p.repo)}
    >
      <defs>
        <filter id="sw-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.8" floodColor={eng} floodOpacity="0.34" />
        </filter>
      </defs>
      <path
        d="M -10 132 C 130 132, 180 94, 310 112 C 425 128, 490 156, 610 138 L 610 164 C 488 182, 420 154, 305 138 C 178 120, 128 158, -10 158 Z"
        fill="var(--map-river)"
        stroke="var(--map-river-edge)"
        strokeWidth="1"
      />
      <text
        x="292"
        y="131"
        textAnchor="middle"
        fontFamily="var(--sw-mono)"
        fontSize="8"
        fontWeight="700"
        fill="#61aaf2"
        opacity="0.62"
        letterSpacing="0.14em"
      >
        {t.bay}
      </text>
      <text
        x="576"
        y="392"
        textAnchor="end"
        fontFamily="var(--sw-mono)"
        fontSize="34"
        fontWeight="900"
        fill="var(--map-ink)"
        opacity="0.06"
      >
        {clip(p.repo.toUpperCase(), 16)}
      </text>

      {/* the trunk: the base the branch was cut from */}
      <line
        x1="34"
        y1={TRUNK_Y}
        x2="564"
        y2={TRUNK_Y}
        stroke="var(--map-trunk)"
        strokeWidth="8.5"
        strokeLinecap="round"
      />
      <line
        x1="34"
        y1={TRUNK_Y}
        x2="564"
        y2={TRUNK_Y}
        stroke="var(--map-station)"
        strokeWidth="1.6"
        strokeDasharray="10 8"
        opacity="0.45"
      />
      <rect x="28" y={TRUNK_Y - 31} width="88" height="17" rx="4" fill="var(--map-trunk)" />
      <text
        x="72"
        y={TRUNK_Y - 19.5}
        textAnchor="middle"
        fontFamily="var(--sw-mono)"
        fontSize="9.2"
        fontWeight="800"
        fill="var(--map-station)"
      >
        BASE · {t.legTrunk}
      </text>
      <circle cx={BASE_X} cy={TRUNK_Y} r="7" fill="var(--map-station)" stroke="var(--map-trunk)" strokeWidth="3.5" />
      <rect
        x={BASE_X - 24}
        y={TRUNK_Y + 12}
        width="86"
        height="14"
        rx="3.5"
        fill="var(--map-plate)"
        stroke="var(--map-plate-border)"
        strokeWidth="0.9"
      />
      <text
        x={BASE_X + 19}
        y={TRUNK_Y + 22}
        textAnchor="middle"
        fontFamily="var(--sw-mono)"
        fontSize="8.5"
        fontWeight="700"
        fill="var(--map-muted)"
      >
        {clip(short(p.baseRef), 14)}
      </text>

      {/* sibling lines of the same repo */}
      <SiblingLines
        t={t}
        codes={p.codes}
        sibs={sibs}
        more={p.siblings.length - sibs.length}
        baseX={BASE_X}
        trunkY={TRUNK_Y}
      />

      {/* the selected line */}
      <path d={full} fill="none" stroke={eng} strokeWidth="14" strokeLinecap="round" opacity="0.16" />
      <path d={solid} fill="none" stroke={eng} strokeWidth="6.8" strokeLinecap="round" filter="url(#sw-glow)" />
      {tail && (
        <path
          d={tail}
          fill="none"
          stroke={eng}
          strokeWidth="6.8"
          strokeLinecap="round"
          strokeDasharray={dirty ? "2 9" : p.pr?.state === "merged" ? undefined : "12 7"}
        />
      )}
      {running && (
        <path
          className="sw-flow"
          d={full}
          fill="none"
          stroke="var(--map-station)"
          strokeWidth="2"
          strokeDasharray="4 20"
          strokeLinecap="round"
          opacity="0.65"
        />
      )}
      <g transform={`translate(114, ${BRANCH_Y})`}>
        <circle r="15.5" fill={eng} stroke="var(--map-station)" strokeWidth="2.8" />
        <text y="4.2" textAnchor="middle" fontFamily="var(--sw-mono)" fontSize="11.5" fontWeight="900" fill="#111">
          {p.code}
        </text>
      </g>
      {hidden > 0 && (
        <text
          x="114"
          y={BRANCH_Y + 32}
          textAnchor="middle"
          fontFamily="var(--sw-mono)"
          fontSize="8.5"
          fontWeight="700"
          fill="var(--map-muted)"
        >
          ⋯ {t.earlier(hidden)}
        </text>
      )}

      {shown.map((c, i) => {
        const cx = xs[i]
        const idx = hidden + i
        const sel = p.station === idx || (p.station === null && idx === p.commits.length - 1)
        const above = i % 2 === 0
        const boxY = above ? BRANCH_Y - 52 : BRANCH_Y + 16
        // Labels alternate above and below, so one may take up to two steps of track.
        const room = n > 1 ? Math.min(124, 2 * step - 8) : 124
        const msg = clip(c.subject, Math.max(8, Math.floor((room - 16) / 6.4)))
        const boxW = Math.min(room, Math.max(84, msg.length * 6.4 + 16))
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the stop strip above the log is the keyboard path
          <g key={c.sha} className="sw-hit" onClick={() => p.onPick(idx)}>
            <title>{`${c.sha.slice(0, 7)} · ${c.subject}`}</title>
            <line
              x1={cx}
              y1={above ? BRANCH_Y - 9 : BRANCH_Y + 9}
              x2={cx}
              y2={above ? boxY + 34 : boxY}
              stroke={eng}
              strokeWidth="1.4"
              opacity="0.7"
            />
            {sel && (
              <circle
                cx={cx}
                cy={BRANCH_Y}
                r="15"
                fill="none"
                stroke={eng}
                strokeWidth="2"
                strokeDasharray="4 3"
                opacity="0.9"
              />
            )}
            <circle
              className="sw-st"
              cx={cx}
              cy={BRANCH_Y}
              r={sel ? 8.5 : 7}
              fill="var(--map-station)"
              stroke={eng}
              strokeWidth="3.6"
            />
            <rect
              x={cx - boxW / 2}
              y={boxY}
              width={boxW}
              height="34"
              rx="6"
              fill={sel ? eng : "var(--map-plate)"}
              stroke={eng}
              strokeWidth={sel ? 1.8 : 1.1}
            />
            <text
              x={cx}
              y={boxY + 13}
              textAnchor="middle"
              fontFamily="var(--sw-mono)"
              fontSize="8.6"
              fontWeight="800"
              fill={sel ? "#111" : eng}
            >
              {p.code}-{String(idx + 1).padStart(2, "0")} · {c.sha.slice(0, 7)}
            </text>
            <text
              x={cx}
              y={boxY + 26}
              textAnchor="middle"
              fontFamily="var(--sw-sans)"
              fontSize="9.8"
              fontWeight={sel ? 800 : 600}
              fill={sel ? "#111" : "var(--map-ink)"}
            >
              {msg}
            </text>
          </g>
        )
      })}

      {dirty && (
        <g>
          <circle
            cx={headX}
            cy={BRANCH_Y}
            r="6"
            fill="var(--map-station)"
            stroke={eng}
            strokeWidth="2.5"
            strokeDasharray="3 2"
          />
          <rect
            x={headX - 40}
            y={wipY}
            width="80"
            height="30"
            rx="6"
            fill="var(--map-plate)"
            stroke={eng}
            strokeWidth="1"
            strokeDasharray="3 2"
          />
          <text
            x={headX}
            y={wipY + 12}
            textAnchor="middle"
            fontFamily="var(--sw-mono)"
            fontSize="8.6"
            fontWeight="800"
            fill={eng}
          >
            {t.laying}
          </text>
          <text
            x={headX}
            y={wipY + 24}
            textAnchor="middle"
            fontFamily="var(--sw-mono)"
            fontSize="9"
            fontWeight="700"
            fill="var(--map-ink)"
          >
            +{p.diff?.added} −{p.diff?.removed}
          </text>
        </g>
      )}

      {p.pr && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: the stop strip above the log is the keyboard path
        <g className="sw-hit" onClick={() => p.onPick("pr")}>
          <title>{`PR #${p.pr.number} · ${p.pr.state}`}</title>
          {p.station === "pr" && (
            <circle
              cx={PR_X}
              cy={TRUNK_Y}
              r="22"
              fill="none"
              stroke={prColor(p.pr)}
              strokeWidth="2"
              strokeDasharray="4 3"
            />
          )}
          <rect
            x={PR_X - 18}
            y={TRUNK_Y - 12}
            width="36"
            height="24"
            rx="12"
            fill="var(--map-station)"
            stroke="var(--map-trunk)"
            strokeWidth="3.6"
          />
          <circle cx={PR_X - 6} cy={TRUNK_Y} r="5.5" fill={eng} />
          <circle cx={PR_X + 6} cy={TRUNK_Y} r="5.5" fill={prColor(p.pr)} />
          <rect x={PR_X - 36} y={TRUNK_Y - 34} width="72" height="17" rx="4.5" fill={prColor(p.pr)} />
          <text
            x={PR_X}
            y={TRUNK_Y - 22.5}
            textAnchor="middle"
            fontFamily="var(--sw-mono)"
            fontSize="9.5"
            fontWeight="900"
            fill="#111"
          >
            ◎ PR #{p.pr.number}
          </text>
          {p.checks.slice(0, 7).map((c, i) => (
            <circle
              key={c.name}
              cx={PR_X - 11 + i * 11 - (Math.min(p.checks.length, 7) - 3) * 5.5}
              cy={TRUNK_Y + 23}
              r="3.6"
              fill={CHECK_FILL[c.state]}
              stroke="var(--map-station)"
              strokeWidth="1"
            />
          ))}
        </g>
      )}

      {(p.sig === "wait" || p.sig === "err") && (
        <g transform={`translate(${headX}, ${BRANCH_Y - 68})`}>
          <rect
            x="-46"
            y="-11"
            width="92"
            height="18"
            rx="9"
            fill={p.sig === "wait" ? "#f0b849" : "#ec6f74"}
            stroke="#1b1917"
            strokeWidth="1.5"
          />
          <text y="1" textAnchor="middle" fontFamily="var(--sw-mono)" fontSize="9" fontWeight="800" fill="#111">
            {p.sig === "wait" ? t.beaconWait : t.beaconErr}
          </text>
        </g>
      )}

      {/* the train at the head of the line, its lamp in the session's signal colour */}
      <g transform={`translate(${trainX}, ${BRANCH_Y})`} pointerEvents="none">
        <rect x="-19" y="-5.5" width="11" height="11" rx="3" fill={eng} stroke="#141210" strokeWidth="1.5" />
        <rect x="-6" y="-5.5" width="11" height="11" rx="3" fill={eng} stroke="#141210" strokeWidth="1.5" />
        <rect x="7" y="-5.5" width="13" height="11" rx="4.5" fill="#fffdf8" stroke={eng} strokeWidth="2.2" />
        <circle cx="14.5" r="2.2" fill={SIG_COLOR[p.sig]} />
      </g>
    </svg>
  )
}
