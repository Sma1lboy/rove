import { IconBrandAppleFilled, IconBrandWindowsFilled } from "@tabler/icons-react"
import { EYE_GAZE_CONFIG, type EyeGazeSpec, type EyePairGaze } from "./bot-eye-gaze.ts"
import type { BotAction, BotLaptop } from "./bots.ts"
import {
  BOT_FACE_BLINK,
  BOT_FACE_EYE_TRACK,
  BOT_FACE_FOCUS,
  BOT_FACE_HANDS,
  BOT_FACE_MARK,
  BOT_FACE_SPARK,
  BOT_FACE_THUMB,
  BOT_FACE_WAIT_OPEN,
  BOT_FACE_WAIT_SQUINT,
  botFaceTick,
} from "./ui/bot.ts"

const BUILTIN_EYES = [
  {
    skin: "#fdf3e5",
    fill: "#27272a",
    eyes: [
      { cx: 38.3, cy: 69.3, rx: 5.2, ry: 11.4, a: 12 },
      { cx: 79.9, cy: 82.7, rx: 5.0, ry: 12.0, a: 18 },
    ],
  },
  {
    skin: "#fcf3e6",
    fill: "#383334",
    eyes: [
      { cx: 41.7, cy: 63.2, rx: 4.2, ry: 9.5, a: 21 },
      { cx: 76.8, cy: 77.1, rx: 4.3, ry: 9.6, a: 22 },
    ],
  },
] as const

const BUILT_EYES = [
  { cx: 67.4, cy: 108.3, rx: 5.5, ry: 13.5, a: 15 },
  { cx: 114.4, cy: 120.7, rx: 5.7, ry: 13.6, a: 14 },
] as const

export const BUILTIN_EYE_SPECS: readonly [EyeGazeSpec, EyeGazeSpec] = [
  { viewBoxSize: 128, eyes: BUILTIN_EYES[0].eyes, bounds: EYE_GAZE_CONFIG.maxOffset.builtin },
  { viewBoxSize: 128, eyes: BUILTIN_EYES[1].eyes, bounds: EYE_GAZE_CONFIG.maxOffset.builtin },
]

export const BUILT_EYE_SPEC: EyeGazeSpec = {
  viewBoxSize: 192,
  eyes: BUILT_EYES,
  bounds: EYE_GAZE_CONFIG.maxOffset.built,
}

export function BuiltinEyeOverlay(props: { index: 0 | 1; gaze: EyePairGaze }) {
  const spec = BUILTIN_EYES[props.index]
  const { gaze } = props
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 128 128" aria-hidden="true" data-tp-part="bot-builtin-eyes">
      {spec.eyes.map((e) => (
        <ellipse
          key={`cover-${e.cx}`}
          cx={e.cx}
          cy={e.cy}
          rx={e.rx + 1.2}
          ry={e.ry + 1.2}
          transform={`rotate(${e.a} ${e.cx} ${e.cy})`}
          fill={spec.skin}
        />
      ))}
      <g data-tp-part="bot-eyes">
        {spec.eyes.map((e, i) => {
          const offset = gaze[i as 0 | 1]
          return (
            <g
              key={e.cx}
              className={BOT_FACE_EYE_TRACK}
              style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
              data-tp-part={i === 0 ? "bot-eye-left" : "bot-eye-right"}
            >
              <g transform={`rotate(${e.a} ${e.cx} ${e.cy})`}>
                <ellipse className={BOT_FACE_BLINK} cx={e.cx} cy={e.cy} rx={e.rx} ry={e.ry} fill={spec.fill} />
              </g>
            </g>
          )
        })}
      </g>
    </svg>
  )
}

export function BuiltFaceEyes(props: { action: BotAction; gaze: EyePairGaze }) {
  const { action, gaze } = props
  if (action === "done") {
    return (
      <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="bot-eyes-done">
        <g transform="rotate(14.8 91 115)">
          <path d="M 58 117 Q 67 104 76 117" fill="none" stroke="#3b3735" strokeWidth={4.6} strokeLinecap="round" />
          <path d="M 105 117 Q 114 104 123 117" fill="none" stroke="#3b3735" strokeWidth={4.6} strokeLinecap="round" />
          <path
            d="M 82 132 Q 91 131 100 132 Q 100 146 91 146 Q 82 146 82 132 Z"
            fill="#f08e88"
            stroke="#5a4642"
            strokeWidth={2.4}
            strokeLinejoin="round"
          />
          <path d="M 85.5 140 Q 91 137 96.5 140 Q 94 144.5 91 144.5 Q 88 144.5 85.5 140 Z" fill="#f9bab4" />
        </g>
      </svg>
    )
  }
  if (action === "waiting") {
    return (
      <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="bot-eyes-waiting">
        <g className={BOT_FACE_WAIT_OPEN}>
          <ellipse cx={67.4} cy={108.3} rx={5.5} ry={13.5} transform="rotate(15 67.4 108.3)" fill="#3b3735" />
          <ellipse cx={114.4} cy={120.7} rx={5.7} ry={13.6} transform="rotate(14 114.4 120.7)" fill="#3b3735" />
        </g>
        <g className={BOT_FACE_WAIT_SQUINT} transform="rotate(14.8 91 115)">
          <path
            d="M 60 107 L 74 114.5 L 60 122"
            fill="none"
            stroke="#3b3735"
            strokeWidth={4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 122 107 L 108 114.5 L 122 122"
            fill="none"
            stroke="#3b3735"
            strokeWidth={4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    )
  }
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true">
      <g data-tp-part="bot-eyes">
        {BUILT_EYES.map((e, i) => {
          const offset = gaze[i as 0 | 1]
          const x = action === "working" ? offset.x * 0.4 : offset.x
          const y = action === "working" ? 3 + offset.y * 0.4 : offset.y
          return (
            <g
              key={e.cx}
              className={BOT_FACE_EYE_TRACK}
              style={{ transform: `translate(${x}px, ${y}px)` }}
              data-tp-part={i === 0 ? "bot-eye-left" : "bot-eye-right"}
            >
              <g transform={`rotate(${e.a} ${e.cx} ${e.cy})`}>
                <ellipse
                  className={action === "working" ? BOT_FACE_FOCUS : BOT_FACE_BLINK}
                  cx={e.cx}
                  cy={e.cy}
                  rx={e.rx}
                  ry={e.ry}
                  fill="#3b3735"
                />
              </g>
            </g>
          )
        })}
      </g>
    </svg>
  )
}

const LAPTOP_BACK_TO_VIEWER = {
  ink: "#4e3f3b",
  stroke: 3.2,
  lid: "M 52 157 Q 51.5 153.5 55 153.5 L 141 153.5 Q 144.5 153.5 144 157 L 139 186 Q 138.5 188.5 136 188.5 L 60 188.5 Q 57.5 188.5 57 186 Z",
  lidFill: "#dae2ee",
  shine: "#f6f9ff",
  base: "M 42 185.5 L 154 185.5 L 151 190.5 L 45 190.5 Z",
  baseFill: "#8692a6",
  glow: { cx: 98, cy: 151, rx: 40, ry: 7, fill: "#98deff", opacity: 0.4 },
} as const

function LaptopMark({ laptop }: { laptop: BotLaptop }) {
  const Icon = laptop === "mac" ? IconBrandAppleFilled : IconBrandWindowsFilled
  return <Icon data-tp-part={`bot-laptop-${laptop}`} color={laptop === "mac" ? "#4a505b" : "#166abb"} />
}

export function BuiltinLaptopMark({ laptop }: { laptop: BotLaptop }) {
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 128 128" aria-hidden="true">
      <g transform="translate(83 114) scale(.57) translate(-12 -12)">
        <circle cx="12" cy="12" r="10" fill="#dae2ee" />
        <LaptopMark laptop={laptop} />
      </g>
    </svg>
  )
}

export function BuiltFaceWorking({ ticks, laptop }: { ticks: boolean; laptop: BotLaptop }) {
  const { glow } = LAPTOP_BACK_TO_VIEWER
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="bot-working">
      <ellipse cx={glow.cx} cy={glow.cy} rx={glow.rx} ry={glow.ry} fill={glow.fill} fillOpacity={glow.opacity} />
      <g data-tp-part="bot-laptop">
        <path
          d={LAPTOP_BACK_TO_VIEWER.base}
          fill={LAPTOP_BACK_TO_VIEWER.baseFill}
          stroke={LAPTOP_BACK_TO_VIEWER.ink}
          strokeWidth={LAPTOP_BACK_TO_VIEWER.stroke}
          strokeLinejoin="round"
        />
      </g>
      <g data-tp-part="bot-laptop-lid">
        <path d={LAPTOP_BACK_TO_VIEWER.lid} fill={laptop === "mac" ? LAPTOP_BACK_TO_VIEWER.lidFill : "#bacce3"} />
        <path d="M 68 155 L 83 155 L 77 187 L 64 187 Z" fill={LAPTOP_BACK_TO_VIEWER.shine} />
        <path d="M 89 155 L 95 155 L 89 187 L 84 187 Z" fill={LAPTOP_BACK_TO_VIEWER.shine} />
        <g transform="translate(86 159)">
          <LaptopMark laptop={laptop} />
        </g>
        <path
          d={LAPTOP_BACK_TO_VIEWER.lid}
          fill="none"
          stroke={LAPTOP_BACK_TO_VIEWER.ink}
          strokeWidth={LAPTOP_BACK_TO_VIEWER.stroke}
          strokeLinejoin="round"
        />
      </g>
      {ticks && (
        <>
          <g className={botFaceTick(false)}>
            <path
              d="M 27 160 L 20 155 M 26 168 L 18 168"
              stroke={LAPTOP_BACK_TO_VIEWER.ink}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </g>
          <g className={botFaceTick(true)}>
            <path
              d="M 169 160 L 176 155 M 170 168 L 178 168"
              stroke={LAPTOP_BACK_TO_VIEWER.ink}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          </g>
        </>
      )}
    </svg>
  )
}

export function BuiltFaceWaiting({ messenger }: { messenger: boolean }) {
  return (
    <svg
      className={BOT_FACE_HANDS}
      viewBox={messenger ? "-33 5 214 214" : "0 0 192 192"}
      aria-hidden="true"
      data-tp-part="bot-waiting"
    >
      <g className={BOT_FACE_MARK}>
        <path
          d="M 148 22 C 148 11 169 10 170 21 C 171 29 159 31 159 39"
          fill="none"
          stroke="#ffffff"
          strokeWidth={15.5}
          strokeLinecap="round"
        />
        <circle cx={159} cy={53} r={8.2} fill="#ffffff" />
        <path
          d="M 148 22 C 148 11 169 10 170 21 C 171 29 159 31 159 39"
          fill="none"
          stroke="#2d2422"
          strokeWidth={12.5}
          strokeLinecap="round"
        />
        <circle cx={159} cy={53} r={6.8} fill="#2d2422" />
        <path
          d="M 148 22 C 148 11 169 10 170 21 C 171 29 159 31 159 39"
          fill="none"
          stroke="#ffe033"
          strokeWidth={7.5}
          strokeLinecap="round"
        />
        <circle cx={159} cy={53} r={4.2} fill="#ffe033" />
      </g>
      <g className={BOT_FACE_WAIT_SQUINT}>
        <path d="M 162 104 L 172 101 M 164 115 L 175 117" stroke="#4e3f3b" strokeWidth={3.2} strokeLinecap="round" />
      </g>
    </svg>
  )
}

export function BuiltFaceDone({ thumb }: { thumb: boolean }) {
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="bot-done">
      <g className={BOT_FACE_MARK}>
        <path
          d="M 138 30 L 152 44 L 182 14"
          fill="none"
          stroke="#ffffff"
          strokeWidth={16.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 138 30 L 152 44 L 182 14"
          fill="none"
          stroke="#24201f"
          strokeWidth={13}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 138 30 L 152 44 L 182 14"
          fill="none"
          stroke="#29c732"
          strokeWidth={8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 141 29 L 152 40 L 179 13"
          fill="none"
          stroke="#86f08c"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g className={BOT_FACE_SPARK}>
        <path
          d="M 18 39 L 10 31 L 16 28 Z M 27 28 L 21 15 L 29 14 Z M 39 24 L 38 11 L 45 14 Z"
          fill="#ffbf2e"
          stroke="#4e3f3b"
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
      </g>
      {thumb && (
        <g className={BOT_FACE_THUMB}>
          <path
            d="M 35 156 L 35 144 Q 35 137 41 137 Q 46 137 46 144 L 46 155 L 54 155 Q 59 155 59 160 L 59 175 Q 59 182 51 182 L 35 182 Q 28 182 28 174 L 28 163 Q 28 156 35 156 Z"
            fill="#fbede0"
            stroke="#4e3f3b"
            strokeWidth={3}
            strokeLinejoin="round"
          />
          <path
            d="M 46 163 L 57 163 M 46 170 L 57 170 M 46 176 L 56 176"
            stroke="#4e3f3b"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
        </g>
      )}
    </svg>
  )
}
