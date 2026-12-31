import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { useEffect, useState } from "react"
import { t } from "../../i18n/index.ts"
import * as s from "../../ui/chat/transcript.ts"
import { START_MS } from "./engine-start.ts"

export function ScreenTail({ tail, starts }: { tail: readonly string[]; starts: boolean }) {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), START_MS)
    return () => clearTimeout(timer)
  }, [])
  if (starts && !late)
    return (
      <output className={s.CHAT_LOADING}>
        <Dots />
        <span className="sr-only">{t("transcript.loading")}</span>
      </output>
    )
  return (
    <div className="contents">
      <p className={s.CHAT_NOTE}>{t("transcript.noHistory")}</p>
      <pre className={`${s.CHAT_TAIL} min-h-0 flex-1 overflow-y-auto`}>{tail.join("\n")}</pre>
    </div>
  )
}
