import { useId } from "react"
import type { StatusMark } from "../rail-glyphs.ts"
import { TONE_CLASS } from "./tone.ts"

export interface EngineIconData {
  readonly viewBox: string
  readonly image?: string
  readonly paths: readonly {
    readonly d: string
    readonly evenodd?: true
    readonly fill?: string
    readonly fade?: readonly [number, number, number, number]
    readonly plate?: true
  }[]
}

const SMALL = "block size-4 flex-none translate-y-px narrow:size-4.5"
const LARGE = "block size-7 flex-none"

function hueOf(text: string): number {
  let sum = 0
  for (const ch of text) sum = (sum * 31 + (ch.codePointAt(0) ?? 0)) % 360
  return sum
}

const BREATH = "animate-mark-pulse motion-reduce:[animation-duration:4.8s]"

export function EngineIcon(props: {
  readonly icon: EngineIconData | undefined
  readonly name?: string | undefined
  readonly seed?: string | undefined
  readonly status?: StatusMark | undefined
  readonly blank?: boolean
  readonly large?: boolean
}) {
  const id = useId()
  const CELL = props.large ? LARGE : SMALL
  if (props.blank) return <span className={CELL} aria-hidden="true" />
  const look = props.status?.look
  if (look === "waiting" || look === "error") {
    return (
      <span
        className={`${CELL} text-center font-mono text-meta leading-4 font-semibold ${TONE_CLASS[props.status?.tone ?? "muted"]}`}
        aria-hidden="true"
      >
        {look === "waiting" ? "?" : "!"}
      </span>
    )
  }
  if (props.icon?.image) {
    return (
      <img
        className={`${CELL} object-contain ${look === "idle" ? "opacity-60" : ""} ${look === "working" ? BREATH : ""}`}
        src={props.icon.image}
        alt={props.name ?? ""}
        aria-hidden={props.name ? undefined : true}
      />
    )
  }
  const tone = props.status && (look === "idle" ? "text-muted" : TONE_CLASS[props.status.tone])
  const seed = props.icon ? "" : (props.seed ?? props.name ?? "").trim()
  const hue = hueOf(seed)
  return (
    <svg
      className={`${CELL} ${tone ?? (props.icon ? "text-ink" : "text-muted")} ${look === "working" ? BREATH : ""}`}
      viewBox={props.icon?.viewBox ?? "0 0 14 14"}
      role={props.name ? "img" : undefined}
      aria-label={props.name}
      aria-hidden={props.name ? undefined : true}
    >
      {props.icon ? (
        props.icon.paths.map((path, i) =>
          path.fade && !tone ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: layers share one outline and never reorder
            <g key={i}>
              <linearGradient
                id={`${id}-${i}`}
                gradientUnits="userSpaceOnUse"
                x1={path.fade[0]}
                y1={path.fade[1]}
                x2={path.fade[2]}
                y2={path.fade[3]}
              >
                <stop stopColor={path.fill ?? "currentColor"} />
                <stop offset="1" stopColor={path.fill ?? "currentColor"} stopOpacity="0" />
              </linearGradient>
              <path d={path.d} fill={`url(#${id}-${i})`} fillRule={path.evenodd ? "evenodd" : undefined} />
            </g>
          ) : path.fade || (tone && path.plate) ? null : (
            <path
              // biome-ignore lint/suspicious/noArrayIndexKey: layers share one outline and never reorder
              key={i}
              d={path.d}
              fill={tone ? "currentColor" : (path.fill ?? "currentColor")}
              fillRule={path.evenodd ? "evenodd" : undefined}
            />
          ),
        )
      ) : seed ? (
        <>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor={`oklch(0.74 0.15 ${hue})`} />
            <stop offset="1" stopColor={`oklch(0.52 0.19 ${hue + 50})`} />
          </linearGradient>
          {tone ? null : <rect width="14" height="14" rx="3.5" fill={`url(#${id})`} />}
          <text
            className="font-mono font-bold"
            x="7"
            y="7.2"
            fontSize={tone ? 11 : 8.5}
            textAnchor="middle"
            dominantBaseline="central"
            fill={tone ? "currentColor" : "white"}
          >
            {[...seed][0]?.toUpperCase()}
          </text>
        </>
      ) : (
        <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      )}
    </svg>
  )
}
