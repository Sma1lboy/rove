import { BuiltFaceEyes } from "../bot-avatar-art.tsx"
import { BOT_FACE_HANDS, BOT_MESSENGER_PIN, BOT_MESSENGER_WAVE, botMessengerHead, botMitten } from "../ui/chat/bot.ts"
import type { EyePairGaze } from "./bot-eye-gaze.ts"
import type { BotAction } from "./bots.ts"

const INK = "#41281f"
const CREAM = "#fff1da"
const TEAL = "#194349"

function Beret({ done }: { done: boolean }) {
  return (
    <g fill="#b84930">
      <path d="M86 24L85 11Q85 6 93 6Q100 6 99 11L98 25Z" />
      <path d="M16 96C-2 92 17 49 44 32C69 15 108 10 137 25C164 39 187 67 176 88Q173 97 162 96Q138 62 93 64Q46 63 16 96Z" />
      <path d="M18 91Q45 39 99 40Q151 41 167 94Q123 59 75 70Q42 72 18 91" fill="#963b2b" stroke="none" />
      <path d="M32 58Q42 41 62 34" fill="none" stroke="#da6b47" strokeWidth={5} />
      <path d="M119 32Q146 39 154 69" fill="none" stroke="#893824" strokeWidth={2.5} />
      <g className={done ? BOT_MESSENGER_PIN : undefined} strokeWidth={3.2}>
        <path d="M114 55L154 39L143 70L133 63L126 70L125 60Z" fill={CREAM} />
        <path d="M126 69V60L146 45L132 62Z" fill="#e7b683" strokeWidth={1.8} />
      </g>
    </g>
  )
}

export function Messenger({ action, gaze }: { action: BotAction; gaze: EyePairGaze }) {
  const done = action === "done"
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true" data-tp-part="rove-messenger">
      <g stroke={INK} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round">
        <path d="M52 182L63 152Q89 140 121 153L139 182Q96 193 52 182Z" fill={TEAL} />
        <path d="M87 161L87 187H104L101 161Z" fill={CREAM} />
        <circle cx="94" cy="168" r="7.5" fill="#e59b25" />
        <circle cx="92" cy="166" r="3" fill="#fff2a2" stroke="none" />
        <path d="M58 140Q43 159 91 162Q143 166 134 141Z" fill={CREAM} />
        <g className={botMessengerHead(action)}>
          <path
            d="M25 105Q16 74 52 52Q93 26 140 61Q171 71 160 103Q158 110 171 109Q169 118 159 120L166 126Q155 132 144 128L130 133L52 136L22 129L26 123Q13 121 14 111Q24 115 25 105Z"
            fill="#563227"
          />
          <path
            d="M33 110C21 108 21 127 37 129C56 158 134 161 148 129C164 127 164 108 153 110C158 79 130 57 91 57C49 57 28 86 33 110Z"
            fill="#fff3e1"
          />
          <g fill="#ffac99" stroke="none">
            <ellipse cx="49" cy="129" rx="10" ry="5.5" />
            <ellipse cx="134" cy="129" rx="10" ry="5.5" />
          </g>
          <path
            d="M33 114Q16 91 26 79Q43 37 100 46Q164 47 155 115Q147 93 129 80L129 93L109 92L100 75L100 92L76 92L70 74L61 93L50 92L53 81Q39 92 33 113Z"
            fill="#694235"
          />
          <path d="M32 96Q49 58 91 59Q130 56 154 93Q146 54 96 50Q39 49 32 96" stroke="none" fill="#4c2c25" />
          <path d="M44 81L48 77M53 77L57 73" stroke="#f8c69f" strokeWidth={3} />
          <Beret done={done} />
          <g stroke="none" transform="rotate(-14.8 91 115)">
            <BuiltFaceEyes action={action} gaze={gaze} />
          </g>
        </g>
      </g>
    </svg>
  )
}

export function MessengerHands({ action }: { action: BotAction }) {
  if (action === "idle") return null
  const typing = action === "working"
  return (
    <svg className={BOT_FACE_HANDS} viewBox="0 0 192 192" aria-hidden="true">
      <g stroke={INK} strokeWidth={4} fill={TEAL} strokeLinejoin="round">
        {typing ? (
          [false, true].map((right) => (
            <g key={String(right)} className={botMitten(action, right)}>
              <g transform={right ? "translate(192 0) scale(-1 1)" : undefined}>
                <path d="M62 151Q23 150 25 179Q26 188 64 185Z" />
                <ellipse cx="51" cy="174" rx="14" ry="12" fill={CREAM} />
              </g>
            </g>
          ))
        ) : action === "waiting" ? (
          <g>
            <path d="M111 159L121 180Q127 191 143 180Q154 171 137 148Z" />
            <ellipse cx="121" cy="149" rx="16" ry="14" fill={CREAM} />
          </g>
        ) : (
          <g className={BOT_MESSENGER_WAVE}>
            <path d="M117 157L146 131L167 151Q151 183 130 182Z" />
            <circle cx="161" cy="134" r="16" fill={CREAM} />
          </g>
        )}
      </g>
    </svg>
  )
}
