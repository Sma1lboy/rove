import { displayWidth } from "@sma1lboy/rove-core/lib/pure/display/display-width.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT_FRAME } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import { composing } from "../terminal/composer/ime.ts"
import * as C from "../ui/chat/composer.ts"
import { parseStartAt } from "./schedule-start.ts"

export function LaterField(props: {
  onSchedule: (at: Date) => void
  onBack: () => void
}) {
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const submit = () => {
    const at = parseStartAt(text, new Date())
    if (!at) return setError(t("newSession.laterBad"))
    props.onSchedule(at)
  }
  const placeholder = t("newSession.laterPlaceholder")
  return (
    <div className={C.LATER}>
      <input
        className={`${INPUT_FRAME} flex-1 px-4 py-2`}
        value={text}
        placeholder={placeholder}
        size={displayWidth(placeholder)}
        aria-label={t("newSession.later")}
        spellCheck={false}
        autoComplete="off"
        // biome-ignore lint/a11y/noAutofocus: the field opens on a click and is what that click asked for
        autoFocus
        aria-invalid={error !== null}
        onChange={(e) => {
          setText(e.target.value)
          setError(null)
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault()
            e.stopPropagation()
            return props.onBack()
          }
          if (e.key !== "Enter" || composing(e)) return
          e.preventDefault()
          e.stopPropagation()
          submit()
        }}
      />
      <Button tone="primary" className="shrink-0" disabled={!text.trim()} onClick={submit}>
        {t("newSession.laterConfirm")}
      </Button>
      <ErrorLine className="w-0 min-w-full px-1 motion-safe:animate-fade-in">{error}</ErrorLine>
    </div>
  )
}
