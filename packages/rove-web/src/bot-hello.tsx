import type { TaskRow } from "rove-bridge/protocol"
import { botAvatar } from "./bots.ts"
import { t } from "./i18n/index.ts"
import { BOT_HELLO, BOT_HELLO_AVATAR, BOT_HELLO_CHAR, BOT_HELLO_LINE, charDelay } from "./ui/bot.ts"

export function BotHello({ task }: { task: TaskRow }) {
  const line = t("bots.hello")
  return (
    <div className={BOT_HELLO}>
      <img className={BOT_HELLO_AVATAR} src={botAvatar(task)} alt="" />
      <p className={BOT_HELLO_LINE} aria-label={line}>
        {Array.from(line, (ch, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a letter's place is its identity
          <span key={i} aria-hidden="true" className={BOT_HELLO_CHAR} style={charDelay(i)}>
            {ch}
          </span>
        ))}
      </p>
    </div>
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
