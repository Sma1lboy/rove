import { TextArea } from "@sma1lboy/rove-ui/forms/textarea.tsx"
import { t } from "../../i18n/index.ts"
import { createStore, useStore } from "../../store.ts"
import { FR_DRAFT, FR_DRAFT_NOTE, FR_SAY } from "../../ui/pages/first-run.ts"

export const firstDraft = createStore("")

export function FirstDraft({ name }: { name: string }) {
  const words = useStore(firstDraft)
  const label = t("firstRun.draftLabel", { name })
  return (
    <div className={FR_DRAFT} data-field="first-draft">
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
