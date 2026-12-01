import React from "react"
import { type TileKind, tileRank, tileSuit } from "./mahjong-rules.ts"
import { tileName } from "./words.ts"

const ZH_NUM = ["一", "二", "三", "四", "五", "六", "七", "八", "九"] as const
const ZH_WIND = ["东", "南", "西", "北"] as const
const EN_WIND = ["E", "S", "W", "N"] as const

const DOT_POS: Record<number, readonly (readonly [number, number, string])[]> = {
  1: [[50, 54, "#b8352d"]],
  2: [
    [50, 32, "#1c6e45"],
    [50, 74, "#234a85"],
  ],
  3: [
    [30, 28, "#234a85"],
    [50, 53, "#b8352d"],
    [70, 78, "#1c6e45"],
  ],
  4: [
    [32, 34, "#234a85"],
    [68, 34, "#1c6e45"],
    [32, 72, "#1c6e45"],
    [68, 72, "#234a85"],
  ],
  5: [
    [30, 30, "#234a85"],
    [70, 30, "#1c6e45"],
    [50, 53, "#b8352d"],
    [30, 76, "#1c6e45"],
    [70, 76, "#234a85"],
  ],
  6: [
    [33, 27, "#1c6e45"],
    [67, 27, "#1c6e45"],
    [33, 55, "#b8352d"],
    [67, 55, "#b8352d"],
    [33, 80, "#b8352d"],
    [67, 80, "#b8352d"],
  ],
  7: [
    [26, 24, "#1c6e45"],
    [50, 30, "#1c6e45"],
    [74, 36, "#1c6e45"],
    [33, 58, "#b8352d"],
    [67, 58, "#b8352d"],
    [33, 81, "#b8352d"],
    [67, 81, "#b8352d"],
  ],
  8: [
    [33, 23, "#234a85"],
    [67, 23, "#234a85"],
    [33, 44, "#234a85"],
    [67, 44, "#234a85"],
    [33, 65, "#234a85"],
    [67, 65, "#234a85"],
    [33, 85, "#234a85"],
    [67, 85, "#234a85"],
  ],
  9: [
    [25, 27, "#234a85"],
    [50, 27, "#234a85"],
    [75, 27, "#234a85"],
    [25, 53, "#b8352d"],
    [50, 53, "#b8352d"],
    [75, 53, "#b8352d"],
    [25, 79, "#1c6e45"],
    [50, 79, "#1c6e45"],
    [75, 79, "#1c6e45"],
  ],
}

const BAMBOO_POS: Record<number, readonly (readonly [number, number, string])[]> = {
  2: [
    [50, 31, "#234a85"],
    [50, 73, "#1c6e45"],
  ],
  3: [
    [50, 28, "#234a85"],
    [32, 72, "#1c6e45"],
    [68, 72, "#1c6e45"],
  ],
  4: [
    [33, 32, "#234a85"],
    [67, 32, "#1c6e45"],
    [33, 72, "#1c6e45"],
    [67, 72, "#234a85"],
  ],
  5: [
    [26, 32, "#1c6e45"],
    [74, 32, "#234a85"],
    [50, 52, "#b8352d"],
    [26, 74, "#234a85"],
    [74, 74, "#1c6e45"],
  ],
  6: [
    [27, 32, "#1c6e45"],
    [50, 32, "#1c6e45"],
    [73, 32, "#1c6e45"],
    [27, 72, "#234a85"],
    [50, 72, "#234a85"],
    [73, 72, "#234a85"],
  ],
  7: [
    [50, 22, "#b8352d"],
    [27, 50, "#1c6e45"],
    [50, 50, "#1c6e45"],
    [73, 50, "#1c6e45"],
    [27, 80, "#234a85"],
    [50, 80, "#234a85"],
    [73, 80, "#234a85"],
  ],
  8: [
    [25, 28, "#1c6e45"],
    [50, 28, "#1c6e45"],
    [75, 28, "#1c6e45"],
    [37, 53, "#b8352d"],
    [63, 53, "#b8352d"],
    [25, 78, "#234a85"],
    [50, 78, "#234a85"],
    [75, 78, "#234a85"],
  ],
  9: [
    [26, 25, "#1c6e45"],
    [50, 25, "#b8352d"],
    [74, 25, "#234a85"],
    [26, 53, "#1c6e45"],
    [50, 53, "#b8352d"],
    [74, 53, "#234a85"],
    [26, 81, "#1c6e45"],
    [50, 81, "#b8352d"],
    [74, 81, "#234a85"],
  ],
}

function TileArt({ kind }: { readonly kind: TileKind }) {
  const suit = tileSuit(kind)
  const rank = tileRank(kind)

  if (suit === "wan") {
    return (
      <svg viewBox="0 0 100 112" className="mj-tile-svg" aria-hidden="true">
        <text
          x="50"
          y="47"
          textAnchor="middle"
          fill="#1e2420"
          fontSize="42"
          fontWeight="700"
          fontFamily="Georgia, 'Songti SC', serif"
        >
          {ZH_NUM[rank - 1]}
        </text>
        <text
          x="50"
          y="95"
          textAnchor="middle"
          fill="#b8352d"
          fontSize="40"
          fontWeight="700"
          fontFamily="Georgia, 'Songti SC', serif"
        >
          万
        </text>
      </svg>
    )
  }

  if (suit === "tong") {
    const pips = DOT_POS[rank] ?? []
    const r = rank === 1 ? 26 : rank <= 5 ? 11.5 : rank <= 7 ? 9.5 : 8.5
    return (
      <svg viewBox="0 0 100 104" className="mj-tile-svg" aria-hidden="true">
        {rank === 1 ? (
          <g>
            <circle cx="50" cy="54" r="28" fill="none" stroke="#1c6e45" strokeWidth="5" />
            <circle cx="50" cy="54" r="18" fill="none" stroke="#b8352d" strokeWidth="4" strokeDasharray="7 4" />
            <circle cx="50" cy="54" r="8" fill="#b8352d" />
          </g>
        ) : (
          pips.map(([cx, cy, color]) => (
            <g key={`${cx}-${cy}`}>
              <circle cx={cx} cy={cy} r={r} fill={color} />
              <circle cx={cx} cy={cy} r={r * 0.42} fill="#faf6ec" />
              <circle cx={cx} cy={cy} r={r * 0.2} fill={color} />
            </g>
          ))
        )}
      </svg>
    )
  }

  if (suit === "tiao") {
    if (rank === 1) {
      return (
        <svg viewBox="0 0 100 104" className="mj-tile-svg" aria-hidden="true">
          <path d="M50 18 L66 42 L56 42 L68 64 L54 64 L58 84 L42 84 L46 64 L32 64 L44 42 L34 42 Z" fill="#1c6e45" />
          <circle cx="50" cy="36" r="5" fill="#b8352d" />
          <path d="M36 86 Q50 94 64 86" fill="none" stroke="#234a85" strokeWidth="5" strokeLinecap="round" />
        </svg>
      )
    }
    const sticks = BAMBOO_POS[rank] ?? []
    const h = rank >= 7 ? 20 : 28
    return (
      <svg viewBox="0 0 100 104" className="mj-tile-svg" aria-hidden="true">
        {sticks.map(([cx, cy, color]) => (
          <g key={`${cx}-${cy}`}>
            <rect x={cx - 4.5} y={cy - h / 2} width="9" height={h} rx="4" fill={color} />
            <line x1={cx - 5.5} y1={cy} x2={cx + 5.5} y2={cy} stroke="#faf6ec" strokeWidth="2.5" />
          </g>
        ))}
      </svg>
    )
  }

  if (suit === "wind") {
    return (
      <svg viewBox="0 0 100 112" className="mj-tile-svg" aria-hidden="true">
        <text
          x="50"
          y="76"
          textAnchor="middle"
          fill="#1b221e"
          fontSize="60"
          fontWeight="700"
          fontFamily="Georgia, 'Songti SC', serif"
        >
          {ZH_WIND[rank]}
        </text>
      </svg>
    )
  }

  // Dragons: 0 = Red (中), 1 = Green (发), 2 = White (白)
  if (rank === 0) {
    return (
      <svg viewBox="0 0 100 112" className="mj-tile-svg" aria-hidden="true">
        <text
          x="50"
          y="78"
          textAnchor="middle"
          fill="#b8352d"
          fontSize="62"
          fontWeight="700"
          fontFamily="Georgia, 'Songti SC', serif"
        >
          中
        </text>
      </svg>
    )
  }
  if (rank === 1) {
    return (
      <svg viewBox="0 0 100 112" className="mj-tile-svg" aria-hidden="true">
        <text
          x="50"
          y="78"
          textAnchor="middle"
          fill="#1c6e45"
          fontSize="60"
          fontWeight="700"
          fontFamily="Georgia, 'Songti SC', serif"
        >
          发
        </text>
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 100 112" className="mj-tile-svg" aria-hidden="true">
      <rect x="20" y="18" width="60" height="76" rx="7" fill="none" stroke="#234a85" strokeWidth="6" />
      <rect
        x="29"
        y="27"
        width="42"
        height="58"
        rx="4"
        fill="none"
        stroke="#234a85"
        strokeWidth="2.5"
        strokeDasharray="6 4"
      />
    </svg>
  )
}

function cornerTag(kind: TileKind, locale?: string): string | null {
  const suit = tileSuit(kind)
  const rank = tileRank(kind)
  if (suit === "wan" || suit === "tong" || suit === "tiao") return String(rank)
  if (suit === "wind" && locale !== "zh") return EN_WIND[rank]
  return null
}

export interface TileFaceProps {
  readonly kind: TileKind
  readonly size: "hand" | "meld" | "discard" | "claim"
  readonly locale?: string
  readonly selected?: boolean
  readonly fresh?: boolean
  readonly highlighted?: boolean
  readonly interactive?: boolean
  readonly onClick?: () => void
}

export function TileFace({ kind, size, locale, selected, fresh, highlighted, interactive, onClick }: TileFaceProps) {
  const tag = cornerTag(kind, locale)
  const label = tileName(kind, locale)
  const cls = [
    "mj-tile",
    `mj-tile-${size}`,
    selected ? "is-selected" : "",
    fresh ? "is-fresh" : "",
    highlighted ? "is-hl" : "",
  ]
    .filter(Boolean)
    .join(" ")

  if (interactive) {
    return (
      <button
        type="button"
        className={cls}
        aria-label={label}
        aria-pressed={Boolean(selected)}
        title={label}
        onClick={onClick}
      >
        {tag && <span className="mj-tile-idx">{tag}</span>}
        <TileArt kind={kind} />
      </button>
    )
  }

  return (
    <span className={cls} title={label} aria-label={label}>
      {tag && size !== "discard" && <span className="mj-tile-idx">{tag}</span>}
      <TileArt kind={kind} />
    </span>
  )
}

export function TileBack({ orientation }: { readonly orientation: "h" | "v" }) {
  return <span className={`mj-back mj-back-${orientation}`} aria-hidden="true" />
}
