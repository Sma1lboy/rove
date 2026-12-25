import { BOT_FACE_BLINK, BOT_FACE_EYE_TRACK, BOT_FACE_HANDS, botMitten } from "../ui/chat/bot.ts"
import type { EyePairGaze } from "./bot-eye-gaze.ts"
import type { BotAction } from "./bots.ts"

const INK = "#302a26"
const SHELL = "#fff4dc"

export function BotHelmet({
  action,
  gaze,
  color = "#d97757",
}: { action: BotAction; gaze: EyePairGaze; color?: string }) {
  const working = action === "working"
  const waiting = action === "waiting"
  const done = action === "done"
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true">
      <g stroke={INK} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round">
        <path d="M54 184Q54 144 96 144T138 184Q96 195 54 184Z" fill={color} />
        <path d="M85 166h22v12H85z" fill={SHELL} />
        <g transform="rotate(8 92 112)">
          <path d="M91 52Q87 30 61 22" fill="none" />
          <path d="M76 31Q39 39 34 10Q69 4 76 31Z" fill={color} />
          <rect x="9" y="83" width="170" height="49" rx="16" fill={color} />
          <path d="M22 103Q22 40 93 40Q166 40 166 103V121Q166 157 114 159H75Q22 157 22 121Z" fill={SHELL} />
          <path
            d="M31 124Q45 144 84 144H109Q145 144 158 123Q155 154 105 156H78Q35 155 31 124"
            fill="#e7c6a3"
            stroke="none"
          />
          <path d="M77 57h32" stroke={color} strokeWidth={8} />
          <rect x="32" y="73" width="122" height="69" rx="30" fill="#203937" />
          <path d="M46 100Q48 86 65 86H90" fill="none" stroke="#40615a" strokeWidth={6} />
          <g transform="rotate(6 91 113)" fill="#fff9d9" stroke="none">
            {gaze.map((offset, i) => {
              const x = i === 0 ? 67 : 114
              const dx = waiting ? 5 : working ? offset.x * 0.4 : offset.x
              const dy = waiting ? -6 : working ? 6 : offset.y
              return (
                <g
                  key={x}
                  className={BOT_FACE_EYE_TRACK}
                  style={{ transform: `translate(${dx}px, ${dy}px)` }}
                  data-tp-part={i === 0 ? "bot-eye-left" : "bot-eye-right"}
                >
                  {done ? (
                    <path d={`M${x - 9} 115q9 -17 18 0`} stroke="#fff9d9" fill="none" strokeWidth={7} />
                  ) : (
                    <rect
                      className={action === "idle" ? BOT_FACE_BLINK : undefined}
                      x={x - 7}
                      y={working ? 103 : 98}
                      width={14}
                      height={working ? 13 : 25}
                      rx={7}
                    />
                  )}
                </g>
              )
            })}
            <path d="M49 127h11m61 0h11" stroke="#f39976" strokeWidth={6} />
          </g>
        </g>
      </g>
    </svg>
  )
}

export function BotMittens({ action }: { action: BotAction }) {
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true">
      <g stroke={INK} strokeWidth={5} fill={SHELL}>
        {[false, true].map((right) => (
          <g key={String(right)} className={botMitten(action, right)}>
            <path
              transform={right ? "translate(192 0) scale(-1 1)" : undefined}
              d="M37 167q-3 -14 9 -17q11 -3 16 7q10 -2 9 9q-1 12 -16 13q-15 1 -18 -12Z"
            />
          </g>
        ))}
      </g>
    </svg>
  )
}
