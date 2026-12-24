import { useRef } from "react"
import { t } from "../i18n/index.ts"
import { useTyped } from "../transcript/decode-text.tsx"
import { riseText } from "../transcript/markdown-view.tsx"
import { CHAT_HELLO, CHAT_SAID, MD, MD_P } from "../ui/chat/transcript.ts"

export function BotHello({ name, typed }: { name: string; typed: boolean }) {
  const type = useRef(typed).current
  const full = t("bots.hello", { name })
  const typing = useTyped(full, type)
  const text = type ? typing : full
  return (
    <article className={CHAT_HELLO} data-tp-part="hello">
      <div className={CHAT_SAID}>
        <div className={MD}>
          <p className={MD_P}>{type ? riseText(text) : text}</p>
        </div>
      </div>
    </article>
  )
}

export function flyFromComposer(el: HTMLElement | null): void {
  const field = el?.closest('[data-tp-part="transcript"]')?.querySelector("textarea")
  if (!el || !field || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const to = el.getBoundingClientRect()
  const from = field.getBoundingClientRect()
  el.animate(
    [
      { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`, opacity: 0.3 },
      { transform: "none", opacity: 1 },
    ],
    { duration: 420, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
  )
}
