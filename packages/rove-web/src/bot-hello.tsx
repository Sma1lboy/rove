import { useRef } from "react"
import { TypedMarkdown } from "./decode-text.tsx"
import { t } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import { CHAT_HELLO, CHAT_SAID } from "./ui/transcript.ts"

export function BotHello({ typed }: { typed: boolean }) {
  const type = useRef(typed).current
  return (
    <article className={CHAT_HELLO} data-tp-part="hello">
      <div className={CHAT_SAID}>
        {type ? <TypedMarkdown fromStart source={t("bots.hello")} /> : <MarkdownView source={t("bots.hello")} />}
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
