import { type RefObject, useEffect, useRef, useState } from "react"
import type { BotAction } from "./bots.ts"
import { reducedMotion } from "./ui.ts"
import {
  BOT_FACE_EYE_TRACK,
  BOT_FACE_HANDS,
  BOT_FACE_MARK,
  BOT_FACE_SPARK,
  BOT_FACE_THUMB,
  BOT_FACE_WAIT_OPEN,
  BOT_FACE_WAIT_SQUINT,
  botFaceHand,
} from "./ui/bot.ts"

export interface EyeOffset {
  readonly x: number
  readonly y: number
}

const ZERO_GAZE: EyeOffset = { x: 0, y: 0 }

export function useEyeGaze(
  active: boolean,
  maxX: number,
  maxY: number,
): { hostRef: RefObject<HTMLSpanElement | null>; gaze: EyeOffset } {
  const hostRef = useRef<HTMLSpanElement>(null)
  const [gaze, setGaze] = useState<EyeOffset>(ZERO_GAZE)
  useEffect(() => {
    if (!active || reducedMotion()) {
      setGaze(ZERO_GAZE)
      return
    }
    const host = hostRef.current
    if (!host) return
    const scope = host.closest("dialog, [data-bot-panel]") ?? host.parentElement
    if (!scope) return
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null
    let frame = 0
    let pending: EyeOffset | null = null
    const flush = () => {
      frame = 0
      if (!pending) return
      const next = pending
      pending = null
      setGaze((prev) => (prev.x === next.x && prev.y === next.y ? prev : next))
    }
    const schedule = (next: EyeOffset) => {
      pending = next
      if (!frame) frame = requestAnimationFrame(flush)
    }
    const onMove = (e: Event) => {
      if (mq?.matches) return
      const pe = e as PointerEvent
      const rect = host.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const dx = pe.clientX - (rect.left + rect.width / 2)
      const dy = pe.clientY - (rect.top + rect.height / 2)
      const dist = Math.hypot(dx, dy)
      if (dist < 1) return schedule(ZERO_GAZE)
      const reach = Math.min(1, dist / 140)
      schedule({
        x: Math.round((dx / dist) * reach * maxX * 10) / 10,
        y: Math.round((dy / dist) * reach * maxY * 10) / 10,
      })
    }
    const reset = () => schedule(ZERO_GAZE)
    const onMotion = () => {
      if (mq?.matches) reset()
    }
    scope.addEventListener("pointermove", onMove, { passive: true })
    scope.addEventListener("pointerleave", reset)
    window.addEventListener("blur", reset)
    mq?.addEventListener("change", onMotion)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      scope.removeEventListener("pointermove", onMove)
      scope.removeEventListener("pointerleave", reset)
      window.removeEventListener("blur", reset)
      mq?.removeEventListener("change", onMotion)
    }
  }, [active, maxX, maxY])
  return { hostRef, gaze: active ? gaze : ZERO_GAZE }
}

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

export function BuiltinEyeOverlay(props: { index: 0 | 1; gaze: EyeOffset }) {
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
      <g
        className={BOT_FACE_EYE_TRACK}
        style={{ transform: `translate(${gaze.x}px, ${gaze.y}px)` }}
        data-tp-part="bot-eyes"
      >
        {spec.eyes.map((e) => (
          <ellipse
            key={e.cx}
            cx={e.cx}
            cy={e.cy}
            rx={e.rx}
            ry={e.ry}
            transform={`rotate(${e.a} ${e.cx} ${e.cy})`}
            fill={spec.fill}
          />
        ))}
      </g>
    </svg>
  )
}

export function BuiltFaceEyes(props: { action: BotAction; gaze: EyeOffset }) {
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
      <g
        className={BOT_FACE_EYE_TRACK}
        style={{ transform: `translate(${gaze.x}px, ${gaze.y}px)` }}
        data-tp-part="bot-eyes"
      >
        <ellipse cx={67.4} cy={108.3} rx={5.5} ry={13.5} transform="rotate(15 67.4 108.3)" fill="#3b3735" />
        <ellipse cx={114.4} cy={120.7} rx={5.7} ry={13.6} transform="rotate(14 114.4 120.7)" fill="#3b3735" />
      </g>
    </svg>
  )
}

export function BuiltFaceWorking() {
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="bot-hands">
      <g data-tp-part="bot-laptop">
        <path
          d="M 36 183 L 149 183 L 146 190 Q 145 191 143 191 L 40 191 Q 38 191 37 190 Z"
          fill="#8692a6"
          stroke="#4e3f3b"
          strokeWidth={3.2}
          strokeLinejoin="round"
        />
        <path
          d="M 42 173 L 141 173 Q 143 173 144 175 L 150 183 Q 150 184 148 184 L 36 184 Q 34 184 35 182 L 40 175 Q 41 173 42 173 Z"
          fill="#bcc6d6"
          stroke="#4e3f3b"
          strokeWidth={3.2}
          strokeLinejoin="round"
        />
        <path d="M 48 176 L 134 176 L 139 181.5 L 43 181.5 Z" fill="#5a6375" />
        <path d="M 136 172 L 158 125 L 163 126 L 142 173 Z" fill="#9bdeff" fillOpacity={0.58} />
        <path
          d="M 140 175 L 161 124 Q 162 121.5 165 122 L 184 127 Q 186.5 128 185.5 130.5 L 154 187 Q 152.5 189 150 188 L 143 184 Z"
          fill="#9aa6ba"
        />
        <path
          d="M 144 176 L 166 124.5 Q 167 122.5 169.5 123 L 184 127 Q 186.5 128 185.5 130.5 L 154 187 Q 152.5 189 150 188 Z"
          fill="#dae2ee"
        />
        <path d="M 154 169 L 172 130 L 178 132 L 160 171 Z" fill="#f6f9ff" />
        <circle cx={166} cy={152} r={3.4} fill="#f6f9ff" stroke="#9aa6ba" strokeWidth={1.3} />
        <path
          d="M 140 175 L 161 124 Q 162 121.5 165 122 L 184 127 Q 186.5 128 185.5 130.5 L 154 187 Q 152.5 189 150 188 L 143 184 Z"
          fill="none"
          stroke="#4e3f3b"
          strokeWidth={3.2}
          strokeLinejoin="round"
        />
        <path d="M 144 176 L 167 124" stroke="#4e3f3b" strokeWidth={2.2} strokeLinecap="round" />
      </g>
      {[57, 96].map((x, i) => (
        <g key={x} className={botFaceHand(i === 1)}>
          <rect x={x} y={165} width={25} height={18} rx={8.5} fill="#fbede0" stroke="#4e3f3b" strokeWidth={2.8} />
          <path
            d={`M ${x + 8} 177 L ${x + 8} 182 M ${x + 16} 177 L ${x + 16} 182`}
            stroke="#4e3f3b"
            strokeWidth={2}
            strokeLinecap="round"
          />
        </g>
      ))}
    </svg>
  )
}

export function BuiltFaceWaiting() {
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="bot-waiting">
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

export function BuiltFaceDone() {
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
    </svg>
  )
}
