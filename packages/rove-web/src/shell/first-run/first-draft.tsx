import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { useEffect } from "react"
import { t } from "../../i18n/index.ts"
import { type Store, useStore } from "../../store.ts"
import { getDraft, setDraft, subscribeDrafts } from "../../terminal/composer/term-drafts.ts"
import { FR_DRAFT, FR_DRAFT_NOTE, FR_SAY } from "../../ui/pages/first-run.ts"

const KEPT = "form/first-run"
export const firstDraft: Store<string> = {
  get: () => getDraft(KEPT),
  set: (next) => setDraft(KEPT, next),
  subscribe: subscribeDrafts,
}

let composing = false
let waiting: (() => void)[] = []
function composed(now: boolean): void {
  composing = now
  if (now) return
  const go = waiting
  waiting = []
  setTimeout(() => {
    for (const run of go) run()
  }, 0)
}

export function takeFirstDraft(): Promise<string> {
  const take = () => {
    const words = firstDraft.get().trim()
    firstDraft.set("")
    return words
  }
  if (!composing) return Promise.resolve(take())
  return new Promise((resolve) => waiting.push(() => resolve(take())))
}

export function FirstDraft({ name }: { name: string }) {
  const words = useStore(firstDraft)
  const label = t("firstRun.draftLabel", { name })
  useEffect(() => () => composed(false), [])
  return (
    <div
      className={FR_DRAFT}
      data-field="first-draft"
      onCompositionStart={() => composed(true)}
      onCompositionEnd={() => composed(false)}
    >
      <p className={FR_SAY}>{label}</p>
      <TextArea
        label={label}
        value={words}
        rows={2}
        maxRows={5}
        placeholder={t("firstRun.draftHint")}
        onChange={(next) => firstDraft.set(next)}
      />
      <p className={FR_DRAFT_NOTE}>{t("firstRun.draftNote")}</p>
    </div>
  )
}
