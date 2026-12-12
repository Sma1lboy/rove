import { BOT_FILE_LIMIT } from "@sma1lboy/rove-core/bots/file-limit.ts"
import { type RefObject, useMemo } from "react"
import { t } from "../i18n/index.ts"
import { BOT_ASK, BOT_ASK_CONTEXT, BOT_EMPTY } from "./bot.ts"
import { Button } from "./button.tsx"

const encoder = new TextEncoder()

export function fileBudget(draft: string | null) {
  return BOT_FILE_LIMIT - (draft ? encoder.encode(draft).length : 0)
}

export function useFileBudget(draft: string | null) {
  return useMemo(() => fileBudget(draft), [draft])
}

export function excessStart(value: string) {
  const { read } = encoder.encodeInto(value, new Uint8Array(BOT_FILE_LIMIT))
  const last = new Intl.Segmenter().segment(value).containing(read - 1)
  const end = last && last.index + last.segment.length > read ? last.index : read
  return value.slice(0, end).replaceAll("\r\n", "\n").length
}

export const overLimitMessage = (remaining: number) =>
  t("bots.fileOver", { count: -remaining, limit: BOT_FILE_LIMIT / 1024 })

export function FileSizeHint({
  remaining,
  field,
  draft,
}: { draft: string; remaining: number; field: RefObject<HTMLTextAreaElement | null> }) {
  if (remaining > BOT_FILE_LIMIT / 10) return null
  if (remaining >= 0)
    return (
      <output className={`${BOT_EMPTY} motion-safe:animate-fade-in`}>
        {t("bots.fileRemaining", { count: remaining })}
      </output>
    )
  const select = () => {
    const el = field.current
    if (!el) return
    const start = excessStart(draft)
    el.focus()
    el.setSelectionRange(start, el.value.length)
    el.scrollTop = el.scrollHeight
    el.scrollIntoView({ block: "nearest" })
  }
  return (
    <div className={`${BOT_ASK} motion-safe:animate-fade-in`}>
      <p role="alert" className={BOT_ASK_CONTEXT}>
        {overLimitMessage(remaining)}
      </p>
      <Button onClick={select}>{t("bots.fileExcess")}</Button>
    </div>
  )
}
